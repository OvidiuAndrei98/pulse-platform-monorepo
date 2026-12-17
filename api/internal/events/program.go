package events

import (
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"pulse-api/internal/common"
)

type EventProgram struct {
	Mode     string         `json:"mode"`
	Sessions []EventSession `json:"sessions"`
}

type EventSession struct {
	ID          string     `json:"id"`
	Date        string     `json:"date"`
	StartTime   time.Time  `json:"startTime"`
	EndTime     time.Time  `json:"endTime"`
	LastEntryAt *time.Time `json:"lastEntryAt,omitempty"`
	Cancelled   bool       `json:"cancelled,omitempty"`
}

var errInvalidProgram = errors.New("INVALID_EVENT_PROGRAM")
var errInvalidAccess = errors.New("INVALID_TICKET_SESSIONS")

// Each additional night must be explicit, including in continuous mode.
// The access window may end before the show or gates may close early.
func (program *EventProgram) encode(start, end time.Time) ([]byte, error) {
	if program == nil {
		return nil, nil
	}
	switch program.Mode {
	case "single":
		if len(program.Sessions) != 0 {
			return nil, errInvalidProgram
		}
		program.Sessions = []EventSession{}
	case "continuous", "daily":
		if len(program.Sessions) == 0 || len(program.Sessions) > 128 {
			return nil, errInvalidProgram
		}
	default:
		return nil, errInvalidProgram
	}
	seen := make(map[string]bool)
	for _, s := range program.Sessions {
		var id pgtype.UUID
		if id.Scan(s.ID) != nil || !id.Valid || id.String() != s.ID || seen[s.ID] ||
			id.Bytes[6]>>4 < 1 || id.Bytes[6]>>4 > 5 || id.Bytes[8]>>6 != 2 ||
			s.StartTime.Before(start) || s.EndTime.After(end) || !s.StartTime.Before(s.EndTime) ||
			s.LastEntryAt != nil && (!s.LastEntryAt.After(s.StartTime) || s.LastEntryAt.After(s.EndTime)) {
			return nil, errInvalidProgram
		}
		seen[s.ID] = true
		nightStart, nightEnd, err := common.NightBounds(s.Date)
		// A 05:30 opening may be declared for its actual local date instead.
		if err != nil || !s.StartTime.Before(nightEnd) ||
			s.StartTime.Before(nightStart) && s.StartTime.In(common.BucharestZone).Format(time.DateOnly) != s.Date {
			return nil, errInvalidProgram
		}
	}
	return json.Marshal(program)
}

func (program *EventProgram) access(ids []string) ([]pgtype.UUID, error) {
	if program == nil || program.Mode == "single" {
		if len(ids) != 0 {
			return nil, errInvalidAccess
		}
		return nil, nil
	}
	if len(ids) == 0 || len(ids) > len(program.Sessions) {
		return nil, errInvalidAccess
	}
	remaining := make(map[string]bool)
	for _, session := range program.Sessions {
		remaining[session.ID] = true
	}
	selected := make([]pgtype.UUID, len(ids))
	for i, id := range ids {
		if !remaining[id] || selected[i].Scan(id) != nil {
			return nil, errInvalidAccess
		}
		delete(remaining, id)
	}
	return selected, nil
}

func eventLive(raw []byte, start, end, now time.Time) bool {
	if now.Before(start) || !now.Before(end) {
		return false
	}
	if len(raw) == 0 {
		return true
	}
	var program EventProgram
	if json.Unmarshal(raw, &program) != nil {
		return false
	}
	if program.Mode != "daily" {
		return true
	}
	for _, session := range program.Sessions {
		if !session.Cancelled && !now.Before(session.StartTime) && now.Before(session.EndTime) {
			return true
		}
	}
	return false
}

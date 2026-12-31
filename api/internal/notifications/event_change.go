package notifications

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"pulse-api/internal/common"
)

// Use the original edit for both the inbox and push, even if the organizer has
// since changed the event again. Only public schedule and venue data belongs here.
type eventChange struct {
	Status, LocationStatus       string
	Start, End, Doors, LastEntry [2]string
	Sessions                     [3]struct{ Start, End, Entry [2]string }
	SessionCount                 int
	Venue, Address               [2]string
	Program                      bool
}

type EventChangeSummary struct {
	RO string `json:"ro"`
	EN string `json:"en"`
}

func summarizeChange(raw []byte) *EventChangeSummary {
	var change eventChange
	if len(raw) == 0 || json.Unmarshal(raw, &change) != nil || change == (eventChange{}) {
		return nil
	}
	return &EventChangeSummary{RO: change.describe(true), EN: change.describe(false)}
}

func (item *NotificationResponse) applyEventChange(raw []byte) {
	if item.EventChange = summarizeChange(raw); item.EventChange != nil {
		item.EventTitle = item.Title
		item.Body = item.EventChange.RO
	}
}

func (c eventChange) describe(ro bool) string {
	local := func(romanian, english string) string {
		if ro {
			return romanian
		}
		return english
	}
	var parts []string
	switch c.Status {
	case "cancelled":
		return local("Evenimentul a fost anulat.", "The event was cancelled.")
	case "cancel_pending":
		return local("Organizatorul a cerut anularea evenimentului. Cererea este în curs de verificare.", "The organizer requested cancellation. The request is under review.")
	case "refunding":
		return local("Anularea a fost aprobată. Evenimentul nu va mai avea loc.", "Cancellation was approved. The event will no longer take place.")
	case "published":
		parts = append(parts, local("Evenimentul este din nou public.", "The event is public again."))
	case "":
	default:
		return local("Evenimentul nu mai este public.", "The event is no longer public.")
	}
	date := func(t time.Time, year bool) string {
		month := t.Format("January")
		if ro {
			month = []string{"ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"}[t.Month()-1]
		}
		if year {
			month += t.Format(" 2006")
		}
		return t.Format("2 ") + month
	}
	times := func(pair [2]string, action, removed string) {
		if pair[0] == pair[1] {
			return
		}
		var dates [2]time.Time
		for i, raw := range pair {
			if raw == "" {
				continue
			}
			t, err := time.Parse(time.RFC3339, raw)
			if err != nil {
				return
			}
			dates[i] = t.In(common.BucharestZone)
		}
		before, after := dates[0], dates[1]
		if after.IsZero() {
			parts = append(parts, removed+date(before, false)+local(", ora ", " at ")+before.Format("15:04")+".")
			return
		}
		showYears := !before.IsZero() && before.Year() != after.Year()
		sameDay := !showYears && before.YearDay() == after.YearDay() && !before.IsZero()
		clock := "15:04"
		// During the autumn clock change the same wall time occurs twice.
		if sameDay && before.Format(clock) == after.Format(clock) && before.Format("-07") != after.Format("-07") {
			clock = "15:04 MST"
		}
		sentence := local("Pe ", "On ") + date(after, showYears) + ", " + action + local(" la ", " at ") + after.Format(clock)
		if !before.IsZero() {
			previous := before.Format(clock)
			if !sameDay {
				previous = date(before, showYears) + local(", ora ", " at ") + previous
			}
			sentence += local(" în loc de ", " instead of ") + previous
		}
		parts = append(parts, sentence+".")
	}
	times(c.Start, local("evenimentul începe", "the event starts"), local("S-a eliminat ora de începere din ", "The start time was removed for "))
	times(c.End, local("evenimentul se termină", "the event ends"), local("S-a eliminat ora de încheiere din ", "The end time was removed for "))
	if c.Doors != c.Start {
		times(c.Doors, local("se deschid porțile", "doors open"), local("S-a eliminat ora de deschidere a porților din ", "The doors opening time was removed for "))
	}
	if c.LastEntry != c.End {
		times(c.LastEntry, local("ultima intrare este", "last entry is"), local("S-a eliminat ora limită de intrare din ", "The last entry time was removed for "))
	}
	switch c.LocationStatus {
	case "hidden":
		parts = append(parts, local("Locație în curs de confirmare.", "Location pending confirmation."))
	case "confirmed":
		parts = append(parts, local("Locația a fost confirmată. Verifică detaliile evenimentului.", "The location was confirmed. Check the event details."))
	case "refused":
		parts = append(parts, local("Așteaptă confirmarea noii locații înainte de plecare.", "Wait for the new location to be confirmed before leaving."))
	}
	place := func(pair [2]string, action, removed string) {
		oldValue, newValue := strings.TrimSpace(pair[0]), strings.TrimSpace(pair[1])
		if newValue == "" {
			parts = append(parts, removed+oldValue+".")
			return
		}
		sentence := action + newValue
		if oldValue != "" {
			sentence += local(" în loc de ", " instead of ") + oldValue
		}
		parts = append(parts, sentence+".")
	}
	if c.Venue[0] != c.Venue[1] {
		place(c.Venue, local("Evenimentul are loc la ", "The event is now at "), local("Evenimentul nu mai are loc la ", "The event is no longer at "))
	} else if c.Address[0] != c.Address[1] {
		place(c.Address, local("Noua adresă este ", "The new address is "), local("Adresa nu mai este ", "The address is no longer "))
	} else if c.Venue != [2]string{} {
		parts = append(parts, local("Punctul de pe hartă s-a schimbat.", "The location on the map changed."))
	}
	if c.SessionCount > len(c.Sessions) {
		parts = append(parts, fmt.Sprintf(local("S-a schimbat programul pentru %d sesiuni.", "The schedule changed for %d sessions."), c.SessionCount))
	}
	for _, session := range c.Sessions {
		if session.Start != c.Start {
			action := local("sesiunea începe", "the session starts")
			if session.Start[0] == "" {
				action = local("s-a adăugat o sesiune", "a new session starts")
			}
			times(session.Start, action, local("S-a anulat sesiunea din ", "The cancelled session was on "))
		}
		if session.End != c.End {
			times(session.End, local("sesiunea se termină", "the session ends"), local("S-a eliminat ora de final a sesiunii din ", "The session end time was removed for "))
		}
		if session.Entry != c.LastEntry {
			times(session.Entry, local("ultima intrare la sesiune este", "last entry to the session is"), local("S-a eliminat ora limită de intrare la sesiunea din ", "The last session entry time was removed for "))
		}
	}
	if c.Program || len(parts) == 0 {
		parts = append(parts, local("Programul sesiunilor s-a schimbat.", "The session schedule changed."))
	}
	return strings.Join(parts, "\n")
}

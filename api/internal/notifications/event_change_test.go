package notifications

import (
	"strings"
	"testing"
	"time"
)

func TestProgramChangePushUsesSnapshotInDeviceLanguage(t *testing.T) {
	raw := []byte(`{"start":["2026-11-01T20:00:00Z","2026-11-01T21:00:00Z"],"venue":["Old","New"]}`)
	for _, tc := range []struct{ kind, language, want string }{
		{"ticket_program_changed", "ro", "Pe 1 noiembrie, evenimentul începe la 23:00 în loc de 22:00.\nEvenimentul are loc la New în loc de Old."},
		{"order_program_changed", "en", "On 1 November, the event starts at 23:00 instead of 22:00.\nThe event is now at New instead of Old."},
	} {
		job := pushJob{Type: tc.kind, Language: tc.language, EventTitle: "After Dark", ProgramChange: raw}
		msg := pushMessage(job, time.Now())
		if msg["title"] != job.EventTitle || msg["body"] != tc.want || len(msg["data"].(map[string]string)) != 3 {
			t.Fatalf("unexpected push: %+v", msg)
		}
	}
}

func TestProgramChangeKinds(t *testing.T) {
	for _, tc := range []struct{ raw, ro, en string }{
		{`{"status":"cancel_pending"}`, "în curs de verificare", "under review"},
		{`{"status":"cancelled"}`, "a fost anulat", "was cancelled"},
		{`{"status":"refunding"}`, "Anularea a fost aprobată", "Cancellation was approved"},
		{`{"sessions":[{"start":["2026-11-01T20:00:00Z",null]}]}`, "S-a anulat sesiunea din 1 noiembrie, ora 22:00", "The cancelled session was on 1 November at 22:00"},
		{`{"lastEntry":[null,"2026-11-01T21:00:00Z"]}`, "Pe 1 noiembrie, ultima intrare este la 23:00", "On 1 November, last entry is at 23:00"},
		{`{"doors":["2026-12-31T21:00:00Z","2026-12-31T22:30:00Z"]}`, "1 ianuarie 2027, se deschid porțile la 00:30 în loc de 31 decembrie 2026, ora 23:00", "1 January 2027, doors open at 00:30 instead of 31 December 2026 at 23:00"},
		{`{"address":["A","B"]}`, "Noua adresă este B în loc de A", "The new address is B instead of A"},
		{`{"venue":["X","X"]}`, "Punctul de pe hartă", "location on the map"},
	} {
		summary := summarizeChange([]byte(tc.raw))
		if summary == nil || !strings.Contains(summary.RO, tc.ro) || !strings.Contains(summary.EN, tc.en) {
			t.Errorf("%s: %+v", tc.raw, summary)
		}
	}
	for _, raw := range []string{"", "null", "{}", "invalid"} {
		if summarizeChange([]byte(raw)) != nil {
			t.Errorf("missing change must not fabricate a reason: %s", raw)
		}
	}
}

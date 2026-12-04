package diagnostics

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func nativeTestReport() Report {
	r := testReport(1)
	r.ErrorType, r.Category, r.Screen = "Unknown", "unknown", "Unknown"
	r.Breadcrumbs, r.Frames = []string{}, []Frame{}
	signal, exceptionType, offset := 6, 10, int64(1888)
	r.NativeCrash = &NativeCrash{Signal: &signal, ExceptionType: &exceptionType,
		Frames: []NativeFrame{{ImageUUID: "70b89f27-1634-3580-a695-57cdb41d7743", Offset: &offset}}}
	return r
}

func TestNativeCrashIngestionAndAdminList(t *testing.T) {
	r := nativeTestReport()
	store := &memoryStore{}
	h := Handler{Store: store, Now: func() time.Time { return testNow }}
	if got := ingest(&h, body(r)); got.Code != 204 || len(store.saved) != 1 || store.saved[0].NativeCrash == nil {
		t.Fatalf("native crash not stored: %d %s", got.Code, got.Body)
	}
	store.rows = []Entry{{Report: store.saved[0], Fingerprint: fingerprint(r), ReceivedAt: testNow}}
	w := httptest.NewRecorder()
	h.List(w, httptest.NewRequest("GET", "/admin/client-errors?platform=ios", nil))
	var page struct{ Items []Entry }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || len(page.Items) != 1 ||
		page.Items[0].NativeCrash == nil || *page.Items[0].NativeCrash.Frames[0].Offset != 1888 || store.platform != "ios" {
		t.Fatalf("native crash not listed: %d %s", w.Code, w.Body)
	}
	key := fingerprint(r)
	r.ID = testReport(2).ID
	r.OccurredAt = r.OccurredAt.Add(-time.Hour)
	if fingerprint(r) != key {
		t.Fatal("ids or timestamps affect grouping")
	}
	*r.NativeCrash.Frames[0].Offset += 8
	if fingerprint(r) == key {
		t.Fatal("different native frames grouped together")
	}
}

func TestNativeCrashRejectsRawAndMixedReports(t *testing.T) {
	raw := body(nativeTestReport())
	for name, input := range map[string]string{
		"android":         strings.Replace(raw, `"ios"`, `"android"`, 1),
		"not fatal":       strings.Replace(raw, `"fatal":true`, `"fatal":false`, 1),
		"no signal":       strings.Replace(raw, `"signal":6,`, "", 1),
		"bad signal":      strings.Replace(raw, `"signal":6`, `"signal":999`, 1),
		"no offset":       strings.Replace(raw, `"offset":1888`, `"offset":null`, 1),
		"negative offset": strings.Replace(raw, `"offset":1888`, `"offset":-1`, 1),
		"raw address":     strings.Replace(raw, `"offset":1888`, `"offset":1888,"address":781923689022`, 1),
		"raw message":     strings.Replace(raw, `"signal":6`, `"signal":6,"message":"private@example.test"`, 1),
		"raw path":        strings.Replace(raw, `70b89f27-1634-3580-a695-57cdb41d7743`, `Documents/private`, 1),
		"mixed kind":      strings.Replace(raw, `"category":"unknown"`, `"category":"network"`, 1),
	} {
		t.Run(name, func(t *testing.T) {
			store := &memoryStore{}
			h := Handler{Store: store, Now: func() time.Time { return testNow }}
			if got := ingest(&h, input); got.Code != 400 || store.calls != 0 {
				t.Fatalf("invalid crash accepted: %d", got.Code)
			}
		})
	}
}

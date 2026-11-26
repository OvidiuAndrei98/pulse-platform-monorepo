package simulator

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"pulse-api/internal/diagnostics"
	"runtime"
	"sort"
	"sync"
	"time"
)

type Operation struct {
	Count              int     `json:"count"`
	ExpectedRejections int     `json:"expectedRejections"`
	Failures           int     `json:"failures"`
	Cancelled          int     `json:"cancelled,omitempty"`
	P50                float64 `json:"p50Ms"`
	P95                float64 `json:"p95Ms"`
	P99                float64 `json:"p99Ms"`
	samples            []float64
}
type Check struct {
	Name       string `json:"name"`
	Passed     bool   `json:"passed"`
	Detail     string `json:"detail"`
	Unverified bool   `json:"unverified,omitempty"`
}
type Log struct {
	At    time.Time `json:"at"`
	Step  string    `json:"step"`
	State string    `json:"state"`
}
type Report struct {
	Phase              string               `json:"phase"`
	SetupRequests      int                  `json:"setupRequests"`
	TrafficRequests    int                  `json:"trafficRequests"`
	Achieved           map[string]int64     `json:"achieved"`
	Incidents          map[string]int       `json:"incidents"`
	RunID              string               `json:"runId"`
	State              string               `json:"state"`
	Config             Config               `json:"config"`
	StartedAt          *time.Time           `json:"startedAt,omitempty"`
	FinishedAt         *time.Time           `json:"finishedAt,omitempty"`
	HTTPRequests       int                  `json:"httpRequests"`
	ExpectedRejections int                  `json:"expectedRejections"`
	UnexpectedFailures int                  `json:"unexpectedFailures"`
	CancelledRequests  int                  `json:"cancelledRequests,omitempty"`
	StartedActors      int                  `json:"startedActors"`
	ReadyActors        int                  `json:"readyActors"`
	Paused             bool                 `json:"paused,omitempty"`
	QueuedCommands     int                  `json:"queuedCommands,omitempty"`
	CompletedActors    int                  `json:"completedActors"`
	ActiveActors       int                  `json:"activeActors"`
	PeakActiveActors   int                  `json:"peakActiveActors"`
	DroppedArrivals    int                  `json:"droppedArrivals"`
	Operations         map[string]Operation `json:"operations"`
	Checks             []Check              `json:"checks"`
	Log                []Log                `json:"log"`
	WaitingFor         string               `json:"waitingFor,omitempty"`
	DiagnosticsSaved   int                  `json:"diagnosticsSaved"`
	DiagnosticsFailed  int                  `json:"diagnosticsFailed"`
	HeapBytes          uint64               `json:"heapBytes"`
	Goroutines         int                  `json:"goroutines"`
	Limits             []string             `json:"limits"`
	Coverage           map[string]Coverage  `json:"coverage,omitempty"`
	Activity           []Activity           `json:"activity,omitempty"`
}
type Run struct {
	interrupted       bool
	pendingIncidents  map[string]bool
	mu                sync.Mutex
	Manifest          Manifest
	Config            Config
	report            Report
	cancel            context.CancelFunc
	done              chan struct{}
	password          string
	lastLiveCounts    time.Time
	readingLiveCounts bool
	paused            bool
	advance           bool
	webOwner          bool
	heartbeat         time.Time
	diagnostics       diagnostics.Store
	diagnosticSteps   map[string]bool
	clientErrorIDs    map[string]bool
	reportDir         string
	tokens            map[string]string
	cameraHash        string
	totalFinish       chan struct{}
	rateSlots         map[string]time.Time
	commands          []string
	botSeen           map[string]bool
}

// Background browser tabs may throttle three-second timers to once a minute.
// Allow that delay while still bounding abandoned web-owned runs.
const consoleHeartbeatGrace = 2 * time.Minute

func (r *Run) consoleExpired(now time.Time) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.webOwner && now.Sub(r.heartbeat) > consoleHeartbeatGrace
}

func newRun(m Manifest, password string, c Config, store diagnostics.Store, dir string) *Run {
	return &Run{Manifest: m, Config: c, password: password, diagnostics: store, reportDir: dir, done: make(chan struct{}), diagnosticSteps: map[string]bool{}, report: Report{RunID: m.RunID, State: "PREPARED", Config: c, Operations: map[string]Operation{}, Checks: []Check{}, Log: []Log{}, Limits: []string{"Isolated local API and PostgreSQL; no production resources or live payments.", "External payments simulated; no Stripe PaymentSheet, 3DS, Apple Pay or Google Pay certification.", "HTTP polling is the current group transport; this run does not invent WebSocket delivery.", "Application, generator and database share this PC; not a cloud capacity or mobile FPS claim.", "CPU/network and native UI metrics are unavailable; heap/goroutines cover the shared Go process.", "Friendships, account activation and organizer setup are fixtures, not tested API actions."}}}
}
func (r *Run) log(step, state string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.report.Log = append(r.report.Log, Log{time.Now().UTC(), step, state})
	if len(r.report.Log) > 2000 {
		r.report.Log = r.report.Log[len(r.report.Log)-2000:]
	}
}
func (r *Run) waitFor(step string) {
	r.mu.Lock()
	changed := r.report.WaitingFor != step
	r.report.WaitingFor = step
	r.mu.Unlock()
	if changed && step != "" {
		r.log("waiting-for-operator", step)
	}
}
func (r *Run) check(name string, passed bool, detail string) {
	r.mu.Lock()
	r.report.Checks = append(r.report.Checks, Check{Name: name, Passed: passed, Detail: detail})
	r.mu.Unlock()
	if !passed {
		r.problem("invariant-" + name)
	}
}
func (r *Run) observation(check Check) {
	if !check.Unverified {
		r.check(check.Name, check.Passed, check.Detail)
		return
	}
	r.mu.Lock()
	r.report.Checks = append(r.report.Checks, check)
	r.mu.Unlock()
}
func (r *Run) problem(step string) {
	r.mu.Lock()
	if r.diagnosticSteps[step] || len(r.diagnosticSteps) >= 100 {
		r.mu.Unlock()
		return
	}
	r.diagnosticSteps[step] = true
	r.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	err := diagnostics.RecordSimulationFailure(ctx, r.diagnostics, ID(), diagnostics.SimulationContext{RunID: r.Manifest.RunID, Scenario: r.Config.Preset, Step: step}, "Admin")
	r.mu.Lock()
	defer r.mu.Unlock()
	if err != nil {
		r.report.DiagnosticsFailed++
	} else {
		r.report.DiagnosticsSaved++
	}
}
func (r *Run) record(operation string, elapsed time.Duration, failed, expected bool, cancelled ...bool) {
	r.mu.Lock()
	entry := r.report.Operations[operation]
	entry.Count++
	r.report.HTTPRequests++
	if len(cancelled) > 0 && cancelled[0] {
		entry.Cancelled++
		r.report.CancelledRequests++
	}
	if r.report.Phase == "traffic" {
		r.report.TrafficRequests++
	} else {
		r.report.SetupRequests++
	}
	if expected {
		entry.ExpectedRejections++
		r.report.ExpectedRejections++
	}
	if failed {
		entry.Failures++
		r.report.UnexpectedFailures++
	}
	if len(entry.samples) < 20000 {
		entry.samples = append(entry.samples, float64(elapsed.Microseconds())/1000)
	}
	r.report.Operations[operation] = entry
	r.mu.Unlock()
	if failed {
		r.problem(operation)
	}
}
func (r *Run) actor(active bool, success ...bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if active {
		r.report.StartedActors++
		r.report.ActiveActors++
		if r.report.ActiveActors > r.report.PeakActiveActors {
			r.report.PeakActiveActors = r.report.ActiveActors
		}
	} else {
		r.report.ActiveActors--
		if len(success) == 0 || success[0] {
			r.report.CompletedActors++
		}
	}
}
func percentile(values []float64, p float64) float64 {
	if len(values) == 0 {
		return 0
	}
	return values[min(len(values)-1, int(float64(len(values)-1)*p))]
}
func (r *Run) Snapshot() Report {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := r.report
	out.Paused = r.paused
	out.QueuedCommands = len(r.commands)
	out.Checks = append([]Check{}, r.report.Checks...)
	out.Log = append([]Log{}, r.report.Log...)
	out.Activity = append([]Activity{}, r.report.Activity...)
	out.Coverage = map[string]Coverage{}
	for k, v := range r.report.Coverage {
		out.Coverage[k] = v
	}
	out.Operations = map[string]Operation{}
	out.Achieved = map[string]int64{}
	for k, v := range r.report.Achieved {
		out.Achieved[k] = v
	}
	out.Incidents = map[string]int{}
	for k, v := range r.report.Incidents {
		out.Incidents[k] = v
	}
	for k, v := range r.report.Operations {
		samples := append([]float64{}, v.samples...)
		sort.Float64s(samples)
		v.P50 = percentile(samples, .5)
		v.P95 = percentile(samples, .95)
		v.P99 = percentile(samples, .99)
		v.samples = nil
		out.Operations[k] = v
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	out.HeapBytes = mem.HeapAlloc
	out.Goroutines = runtime.NumGoroutine()
	return out
}
func (r *Run) persist() error {
	if err := os.MkdirAll(r.reportDir, 0700); err != nil {
		return err
	}
	report := r.Snapshot()
	body, err := json.MarshalIndent(report, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(r.reportDir, r.Manifest.RunID+".json"), body, 0600)
}

package simulator

import (
	"context"
	"testing"
	"time"
)

func TestTotalCohortsIncludeEveryActor(t *testing.T) {
	for people := 4; people <= MaxParticipants; people++ {
		seen := 0
		for _, g := range totalCohorts(people) {
			size := g[1] - g[0]
			if size < 2 || size > 8 || g[0] != seen {
				t.Fatal("invalid cohort", people, g)
			}
			seen = g[1]
		}
		if seen != people {
			t.Fatal("lost actor", people)
		}
	}
}

func TestParticipantLimitAndIndependentConcurrency(t *testing.T) {
	for _, preset := range []string{"total", "party", "entry", "smoke", "regression", "incidents", "flash-sale"} {
		t.Run(preset, func(t *testing.T) {
			for _, people := range []int{501, 1000, MaxParticipants} {
				c := DefaultConfig(preset)
				c.People = people
				c.Concurrency = 8
				if err := c.Validate(); err != nil {
					t.Fatalf("participants=%d: %v", people, err)
				}
			}
			c := DefaultConfig(preset)
			c.People = MaxParticipants + 1
			if c.Validate() == nil {
				t.Fatal("unbounded participant count")
			}
			c.People = 1000
			c.Concurrency = 101
			if c.Validate() == nil {
				t.Fatal("participant limit must not increase concurrency")
			}
		})
	}
	c := DefaultConfig("interactive")
	c.People = 1000
	if c.Validate() == nil {
		t.Fatal("guided scenario must keep its 4/8-person contract")
	}
}

func TestTotalConfigurationAndCommands(t *testing.T) {
	c := DefaultConfig("total")
	if c.Validate() != nil || c.DurationSeconds != 0 || c.Organizers != 3 || c.People != 64 {
		t.Fatal("invalid Total defaults")
	}
	c.Organizers = 11
	if c.Validate() == nil {
		t.Fatal("unbounded organizer count")
	}
	c = DefaultConfig("smoke")
	c.DurationSeconds = 0
	if c.Validate() == nil {
		t.Fatal("indefinite short test")
	}
	r := newRun(Manifest{}, "", DefaultConfig("total"), nil, t.TempDir())
	r.report.State = "RUNNING"
	if r.queueCommand("delete-production") == nil {
		t.Fatal("unknown command accepted")
	}
	for i := 0; i < 16; i++ {
		if r.queueCommand("event") != nil {
			t.Fatal("bounded queue unavailable")
		}
	}
	if r.queueCommand("event") == nil {
		t.Fatal("unbounded command queue")
	}
	if r.Snapshot().QueuedCommands != 16 || r.nextCommand() != "event" {
		t.Fatal("queue order/snapshot")
	}
	if !r.claimHumanMessage("human-message") || r.claimHumanMessage("human-message") {
		t.Fatal("replied more than once")
	}
	if !r.due("login", time.Minute) || r.due("login", time.Minute) {
		t.Fatal("rate slot not enforced")
	}
}

func TestTotalCoverageDoesNotClaimUnexecutedPaths(t *testing.T) {
	r := newRun(Manifest{}, "", DefaultConfig("total"), nil, t.TempDir())
	r.initializeTotalCoverage()
	before := r.Snapshot()
	if before.Coverage["wardrobe"].Status != "NOT_RUN" || before.Coverage["payments.external"].Status != "BLOCKED" {
		t.Fatal(before.Coverage)
	}
	if err := r.feature(context.Background(), "wardrobe", func() error { return nil }); err != nil {
		t.Fatal(err)
	}
	if before.Coverage["wardrobe"].Status != "NOT_RUN" {
		t.Fatal("snapshot map aliases mutable coverage")
	}
	if r.Snapshot().Coverage["wardrobe"].Completed != 1 {
		t.Fatal("success missing")
	}
	for i := 0; i < 400; i++ {
		r.activity("Ana", "A testat", "")
	}
	if len(r.Snapshot().Activity) != 300 {
		t.Fatal("unbounded activity log")
	}
}

package simulator

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"
)

func TestDrainRetriesUnacknowledgedPaymentsWithoutReplayingHistory(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	for i := 0; i < 15000; i++ {
		id := fmt.Sprintf("already-delivered-%d", i)
		p.sessions[id] = &providerSession{ID: id, PaymentStatus: "paid", Delivered: true}
	}
	for _, id := range []string{"pending-a", "pending-b"} {
		p.sessions[id] = &providerSession{ID: id, PaymentStatus: "paid"}
	}
	p.sessions["unpaid"] = &providerSession{ID: "unpaid", PaymentStatus: "unpaid"}
	calls := map[string]int{}
	failA := true
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		var event struct {
			Data struct {
				Object struct{ ID string } `json:"object"`
			} `json:"data"`
		}
		if err := json.NewDecoder(req.Body).Decode(&event); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		id := event.Data.Object.ID
		calls[id]++
		if id == "pending-a" && failA {
			w.WriteHeader(500)
		}
	})
	if err := p.DrainPaid(context.Background()); err == nil {
		t.Fatal("failed delivery was silently accepted")
	}
	if len(calls) != 2 || calls["pending-a"] != 1 || calls["pending-b"] != 1 || p.sessions["pending-a"].Delivered || !p.sessions["pending-b"].Delivered {
		t.Fatalf("history replayed or one failure blocked another payment: %v", calls)
	}
	failA = false
	if err := p.DrainPaid(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 2 || calls["pending-a"] != 2 || calls["pending-b"] != 1 || !p.sessions["pending-a"].Delivered {
		t.Fatalf("retry included already acknowledged results: %v", calls)
	}
}

func TestExplicitDuplicateConfirmationStillExercisesIdempotency(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	p.sessions["purchase"] = &providerSession{ID: "purchase", PaymentStatus: "unpaid"}
	calls := 0
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) { calls++ })
	if paid, err := p.ConfirmFault(context.Background(), "purchase", "duplicate-confirmation"); err != nil || !paid || calls != 2 {
		t.Fatalf("explicit duplicate was skipped: paid=%v calls=%d err=%v", paid, calls, err)
	}
	if err := p.DrainPaid(context.Background()); err != nil || calls != 2 {
		t.Fatalf("shutdown repeated a completed idempotency test: calls=%d err=%v", calls, err)
	}
}

func TestDrainHonorsCancellationAndPreservesUndeliveredResult(t *testing.T) {
	p := NewProvider("http://127.0.0.1:8091")
	defer p.Close()
	p.sessions["purchase"] = &providerSession{ID: "purchase", PaymentStatus: "paid"}
	calls := 0
	p.webhook = http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) { calls++ })
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := p.DrainPaid(ctx); !errors.Is(err, context.Canceled) || calls != 0 || p.sessions["purchase"].Delivered {
		t.Fatalf("cancelled drain lost its pending result: calls=%d err=%v", calls, err)
	}
}

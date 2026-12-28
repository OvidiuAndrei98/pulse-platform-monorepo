package tickets

import (
	"context"
	"fmt"
	"net/http"
	"sync"
	"time"

	"pulse-api/internal/common"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// One LISTEN connection per active process. Only opaque event IDs cross the
// bus. A bounded stream also periodically reconciles missed messages/sales.
type entryHub struct {
	sync.Mutex
	events map[string]map[chan struct{}]bool
	cancel context.CancelFunc
}

func (h *Handler) publishAdmission(ctx context.Context, id pgtype.UUID) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 150*time.Millisecond)
	defer cancel()
	_, _ = h.DB.Exec(ctx, "SELECT pg_notify('spottr_admissions',$1)", common.UUIDToString(id))
}

func (h *Handler) listenEntries(ctx context.Context) {
	for ctx.Err() == nil {
		conn, err := pgx.ConnectConfig(ctx, h.DB.Config().ConnConfig.Copy())
		if err == nil {
			_, err = conn.Exec(ctx, "LISTEN spottr_admissions")
			for err == nil {
				msg, e := conn.WaitForNotification(ctx)
				if e != nil {
					break
				}
				h.streams.Lock()
				for ch := range h.streams.events[msg.Payload] {
					select {
					case ch <- struct{}{}:
					default:
					}
				}
				h.streams.Unlock()
			}
			conn.Close(context.Background())
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(3 * time.Second):
		}
	}
}

func (h *Handler) subscribeEntries(key string) (<-chan struct{}, func()) {
	hub := &h.streams
	hub.Lock()
	defer hub.Unlock()
	if len(hub.events) == 0 {
		hub.events = make(map[string]map[chan struct{}]bool)
		ctx, cancel := context.WithCancel(context.Background())
		hub.cancel = cancel
		go h.listenEntries(ctx)
	}
	if hub.events[key] == nil {
		hub.events[key] = make(map[chan struct{}]bool)
	}
	ch := make(chan struct{}, 1)
	hub.events[key][ch] = true
	return ch, func() {
		hub.Lock()
		defer hub.Unlock()
		delete(hub.events[key], ch)
		if len(hub.events[key]) == 0 {
			delete(hub.events, key)
		}
		if len(hub.events) == 0 {
			hub.cancel()
		}
	}
}

func (h *Handler) HandleStreamAdmissions(w http.ResponseWriter, r *http.Request) {
	user, event, ok := h.requireScanner(w, r)
	if !ok {
		return
	}
	flush, ok := w.(http.Flusher)
	if !ok {
		router.RespondWithError(w, 503, "STREAM_UNAVAILABLE")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 48*time.Second)
	defer cancel()
	updates, release := h.subscribeEntries(common.UUIDToString(event))
	defer release()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "private, no-store, no-transform")
	w.Header().Set("X-Accel-Buffering", "no")
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for version := 1; ctx.Err() == nil; version++ {
		var total, used int
		if version > 1 {
			if _, allowed, err := h.canValidateEvent(ctx, event, user); err != nil || !allowed {
				return
			}
		}
		if h.DB.QueryRow(ctx, validationTotalsSQL, event).Scan(&total, &used) != nil {
			return
		}
		if _, err := fmt.Fprintf(w, "data: {\"version\":%d,\"totalTickets\":%d,\"totalScanned\":%d}\n\n", version, total, used); err != nil {
			return
		}
		flush.Flush()
		select {
		case <-ctx.Done():
			return
		case <-heartbeat.C:
		case <-updates:
			select {
			case <-ctx.Done():
				return
			case <-time.After(350 * time.Millisecond):
			}
			select {
			case <-updates:
			default:
			}
		}
	}
}

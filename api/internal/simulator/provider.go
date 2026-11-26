package simulator

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Only Stripe's external boundary is simulated. The real checkout handler
// reserves stock, computes totals, validates recipients and issues each ticket.
type Provider struct {
	mu               sync.Mutex
	sessions         map[string]*providerSession
	keys             map[string]string
	server           *httptest.Server
	webhook          http.Handler
	promotionWebhook http.Handler
	webhookSecret    string
	publicURL        string
	nextFault        string
}
type providerSession struct {
	ID, Account, Capability, SuccessURL, CancelURL    string
	Amount                                            int64
	OrderID, EventID, IntentID, Status, PaymentStatus string
	CampaignID                                        string
	Delivered                                         bool
}

func NewProvider(publicURL string) *Provider {
	p := &Provider{sessions: map[string]*providerSession{}, keys: map[string]string{}, webhookSecret: "whsec_" + secret(), publicURL: publicURL}
	p.server = httptest.NewServer(http.HandlerFunc(p.serve))
	return p
}
func (p *Provider) Close() { p.server.Close() }

// Never lose an already-confirmed provider result when stopping traffic.
func (p *Provider) DrainPaid(ctx context.Context) error {
	p.mu.Lock()
	ids := []string{}
	for id, s := range p.sessions {
		if s.PaymentStatus == "paid" && !s.Delivered {
			ids = append(ids, id)
		}
	}
	p.mu.Unlock()
	sort.Strings(ids)
	var deliveryErrors []error
	for _, id := range ids {
		if err := ctx.Err(); err != nil {
			return errors.Join(append(deliveryErrors, err)...)
		}
		if _, err := p.ConfirmFault(ctx, id, ""); err != nil {
			deliveryErrors = append(deliveryErrors, err)
		}
	}
	return errors.Join(deliveryErrors...)
}
func (p *Provider) Reset() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.sessions = map[string]*providerSession{}
	p.keys = map[string]string{}
	p.nextFault = ""
}
func (p *Provider) SetFault(fault string) { p.mu.Lock(); p.nextFault = fault; p.mu.Unlock() }
func (p *Provider) takeFault() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	f := p.nextFault
	p.nextFault = ""
	return f
}
func (s providerSession) object() map[string]any {
	metadata := map[string]string{"spottr_order_id": s.OrderID, "spottr_event_id": s.EventID}
	if s.CampaignID != "" {
		metadata = map[string]string{"pulse_promotion_campaign_id": s.CampaignID}
	}
	return map[string]any{"id": s.ID, "object": "checkout.session", "mode": "payment", "status": s.Status, "payment_status": s.PaymentStatus, "currency": "ron", "amount_total": s.Amount, "livemode": false, "payment_intent": s.IntentID, "client_reference_id": s.OrderID, "metadata": metadata}
}
func jsonResponse(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func (p *Provider) serve(w http.ResponseWriter, r *http.Request) {
	if r.Method == "POST" && r.URL.Path == "/v1/checkout/sessions" {
		_ = r.ParseForm()
		key := r.Header.Get("Stripe-Account") + ":" + r.Header.Get("Idempotency-Key")
		p.mu.Lock()
		defer p.mu.Unlock()
		id := p.keys[key]
		s := p.sessions[id]
		if s == nil {
			var amount int64
			for i := 0; i < 32; i++ {
				prefix := fmt.Sprintf("line_items[%d]", i)
				q := r.Form.Get(prefix + "[quantity]")
				if q == "" {
					break
				}
				quantity, _ := strconv.ParseInt(q, 10, 64)
				price, _ := strconv.ParseInt(r.Form.Get(prefix+"[price_data][unit_amount]"), 10, 64)
				amount += quantity * price
			}
			s = &providerSession{ID: "cs_test_sim_" + strings.ReplaceAll(ID(), "-", ""), IntentID: "pi_sim_" + strings.ReplaceAll(ID(), "-", ""), Account: r.Header.Get("Stripe-Account"), Capability: secret(), Amount: amount, OrderID: r.Form.Get("metadata[spottr_order_id]"), EventID: r.Form.Get("metadata[spottr_event_id]"), SuccessURL: r.Form.Get("success_url"), CancelURL: r.Form.Get("cancel_url"), Status: "open", PaymentStatus: "unpaid"}
			if s.OrderID == "" {
				s.OrderID = r.Form.Get("client_reference_id")
			}
			s.CampaignID = r.Form.Get("metadata[pulse_promotion_campaign_id]")
			p.sessions[s.ID] = s
			p.keys[key] = s.ID
		}
		obj := s.object()
		obj["url"] = p.publicURL + "/__simulation/payment/" + s.ID + "?cap=" + s.Capability
		jsonResponse(w, 200, obj)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/v1/checkout/sessions/") {
		id := strings.TrimPrefix(r.URL.Path, "/v1/checkout/sessions/")
		expire := strings.HasSuffix(id, "/expire")
		id = strings.TrimSuffix(id, "/expire")
		p.mu.Lock()
		defer p.mu.Unlock()
		s := p.sessions[id]
		if s == nil || s.Account != r.Header.Get("Stripe-Account") {
			jsonResponse(w, 404, map[string]any{"error": map[string]string{"type": "invalid_request_error", "code": "resource_missing", "message": "Unknown simulated session"}})
			return
		}
		if expire && s.Status != "complete" {
			s.Status = "expired"
		}
		jsonResponse(w, 200, s.object())
		return
	}
	jsonResponse(w, 501, map[string]any{"error": map[string]string{"type": "invalid_request_error", "message": "Provider operation not implemented by isolated simulator"}})
}
func (p *Provider) Confirm(ctx context.Context, id string, replay bool) (bool, error) {
	fault := p.takeFault()
	if replay {
		fault = "duplicate-confirmation"
	}
	return p.ConfirmFault(ctx, id, fault)
}
func (p *Provider) ConfirmFault(ctx context.Context, id string, fault string) (bool, error) {
	if fault == "delayed-confirmation" {
		select {
		case <-ctx.Done():
			return false, ctx.Err()
		case <-time.After(1200 * time.Millisecond):
		}
	}
	p.mu.Lock()
	s := p.sessions[id]
	if s == nil {
		p.mu.Unlock()
		return false, fmt.Errorf("unknown simulated session")
	}
	if fault == "payment-declined" {
		s.Status = "expired"
		p.mu.Unlock()
		return false, nil
	}
	s.Status = "complete"
	s.PaymentStatus = "paid"
	snapshot := *s
	p.mu.Unlock()
	payload, _ := json.Marshal(map[string]any{"id": "evt_sim_" + strings.ReplaceAll(ID(), "-", ""), "object": "event", "type": "checkout.session.completed", "account": snapshot.Account, "livemode": false, "data": map[string]any{"object": snapshot.object()}})
	deliver := func() error {
		timestamp := strconv.FormatInt(time.Now().Unix(), 10)
		mac := hmac.New(sha256.New, []byte(p.webhookSecret))
		_, _ = mac.Write([]byte(timestamp + "." + string(payload)))
		request := httptest.NewRequest("POST", "/api/v1/stripe/webhook", strings.NewReader(string(payload))).WithContext(ctx)
		request.Header.Set("Stripe-Signature", "t="+timestamp+",v1="+hex.EncodeToString(mac.Sum(nil)))
		w := httptest.NewRecorder()
		handler := p.webhook
		if snapshot.CampaignID != "" {
			handler = p.promotionWebhook
		}
		if handler == nil {
			return fmt.Errorf("simulated webhook handler missing")
		}
		handler.ServeHTTP(w, request)
		if w.Code != 200 {
			return fmt.Errorf("simulated signed webhook returned HTTP %d", w.Code)
		}
		return nil
	}
	if err := deliver(); err != nil {
		return false, err
	}
	// A successful webhook acknowledgement already reached the real handler.
	// Shutdown must retry only paid results still awaiting that acknowledgement,
	// rather than replaying the entire lifetime of a long-running simulation.
	p.mu.Lock()
	if current := p.sessions[id]; current == s {
		current.Delivered = true
	}
	p.mu.Unlock()
	if fault == "duplicate-confirmation" {
		if err := deliver(); err != nil {
			return false, err
		}
	}
	return true, nil
}
func (p *Provider) CheckoutPage(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimPrefix(r.URL.Path, "/__simulation/payment/")
	p.mu.Lock()
	s := p.sessions[id]
	if s == nil || !hmac.Equal([]byte(r.URL.Query().Get("cap")), []byte(s.Capability)) {
		p.mu.Unlock()
		http.Error(w, "Invalid simulation capability", 403)
		return
	}
	snapshot := *s
	p.mu.Unlock()
	if r.Method == "POST" {
		paid, err := p.Confirm(r.Context(), id, false)
		if err != nil {
			http.Error(w, "Simulated payment could not be reconciled", 503)
			return
		}
		if r.URL.Query().Get("native") == "1" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			fmt.Fprint(w, `<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#090909;color:white;font:18px system-ui;padding:32px"><h1>Plată simulată procesată</h1><p>Fără bani reali. Închide această fereastră pentru a reveni în SPOTTR și a verifica rezultatul.</p>`)
			return
		}
		target := snapshot.CancelURL
		if paid {
			target = strings.ReplaceAll(snapshot.SuccessURL, "{CHECKOUT_SESSION_ID}", url.QueryEscape(id))
		}
		u, err := url.Parse(target)
		if err != nil || !allowedLocalHost(u.Hostname()) {
			http.Error(w, "Non-local return blocked", 400)
			return
		}
		http.Redirect(w, r, target, http.StatusSeeOther)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	fmt.Fprintf(w, `<!doctype html><html lang="ro"><meta name="viewport" content="width=device-width"><title>SPOTTR — plată simulată</title><body style="font:16px system-ui;background:#090909;color:white;max-width:420px;margin:15vh auto;padding:24px"><p>SIMULATOR IZOLAT · FĂRĂ BANI REALI</p><h1>Plată de test</h1><p>Total verificat de SPOTTR: %.2f RON</p><form method="post"><button style="padding:16px;border:0;border-radius:30px;background:#ff0050;color:white;font:inherit">Confirmă plata simulată</button></form><p>Acesta nu este formularul Stripe și nu verifică 3DS/Apple Pay.</p></body></html>`, float64(snapshot.Amount)/100)
}

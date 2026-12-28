package simulator

import (
	"context"
	"crypto/hmac"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	db "pulse-api/db/generated"
	"pulse-api/internal/abuse"
	"pulse-api/internal/auth"
	"pulse-api/internal/diagnostics"
	"pulse-api/internal/events"
	"pulse-api/internal/interactions"
	"pulse-api/internal/notifications"
	"pulse-api/internal/organizer"
	"pulse-api/internal/outings"
	"pulse-api/internal/payments"
	"pulse-api/internal/promotions"
	"pulse-api/internal/router"
	"pulse-api/internal/tickets"
	"pulse-api/internal/users"
	"pulse-api/internal/wardrobe"
)

type Server struct {
	Pool                                                  *pgxpool.Pool
	APIAddress, ControlAddress, PublicAPIURL, AppURL, Dir string
	ControlToken                                          string
	Provider                                              *Provider
	Engine                                                *Engine
	mu                                                    sync.Mutex
	current                                               *Run
	preparing                                             bool
	actors                                                map[string]int
	API                                                   http.Handler
	apiServer, controlServer                              *http.Server
	stopWorkers                                           context.CancelFunc
}

func NewServer(ctx context.Context, dsn, migrations, apiAddress, controlAddress, publicAPIURL, appURL, dir string) (*Server, error) {
	if err := ValidateRuntime(dsn, apiAddress, controlAddress, appURL); err != nil {
		return nil, err
	}
	if err := ValidateRuntime(dsn, apiAddress, controlAddress, publicAPIURL); err != nil {
		return nil, err
	}
	publicOrigin, _ := url.Parse(publicAPIURL)
	if publicOrigin.Port() != apiPort(apiAddress) {
		return nil, errors.New("public API must use the dedicated API port")
	}
	pool, err := OpenDatabase(ctx, dsn, migrations)
	if err != nil {
		return nil, err
	}
	s := &Server{Pool: pool, APIAddress: apiAddress, ControlAddress: controlAddress, PublicAPIURL: publicAPIURL, AppURL: appURL, Dir: dir, ControlToken: secret(), actors: map[string]int{}}
	if err = os.MkdirAll(dir, 0700); err != nil {
		pool.Close()
		return nil, err
	}
	s.Provider = NewProvider(publicAPIURL)
	q := db.New(pool)
	jwtKey := secret()
	if err = os.Setenv("JWT_SECRET", jwtKey); err != nil {
		s.Close()
		return nil, err
	}
	protection, err := abuse.NewProtection(pool, []byte(jwtKey), "")
	if err != nil {
		s.Close()
		return nil, err
	}
	a := auth.NewHandler(q, pool, nil, protection, appURL)
	ev := events.NewHandler(q, pool)
	ev.Abuse = protection
	social := interactions.NewHandler(q)
	th := tickets.NewHandler(q, pool, appURL)
	th.Abuse = protection
	u := users.NewHandler(q, pool)
	nh := notifications.NewHandler(q)
	pr := promotions.NewHandler(q, pool, "", appURL, nil)
	if err = pr.ConfigureIsolatedSimulatorBackend(ctx, s.Provider.server.URL); err != nil {
		s.Close()
		return nil, err
	}
	oh := organizer.NewHandler(q)
	// Media storage, mail, maps and fiscal providers remain explicitly unavailable.
	// Inherited cloud configuration must never make a test call a real service.
	if err = os.Setenv("PUBLIC_API_URL", publicAPIURL); err != nil {
		s.Close()
		return nil, err
	}
	checkout := payments.NewCheckoutHandler(q, pool, "sk_test_isolated_simulator", appURL, nil, nil, protection)
	if err = checkout.ConfigureIsolatedSimulatorBackend(ctx, s.Provider.server.URL); err != nil {
		s.Close()
		return nil, err
	}
	checkout.ConfigureWebCheckoutReturns(appURL + ",http://localhost:8094,http://localhost:8083,http://127.0.0.1:8083")
	webhook := payments.NewConnectWebhookHandler(q, s.Provider.webhookSecret, checkout)
	s.Provider.webhook = http.HandlerFunc(webhook.HandleStripeConnectWebhook)
	s.Provider.promotionWebhook = http.HandlerFunc(payments.NewWebhookHandler(s.Provider.webhookSecret, checkout, pr).HandleStripeWebhook)
	diagnosticHandler := &diagnostics.Handler{Store: appDiagnosticStore{PostgresStore: diagnostics.PostgresStore{Pool: pool}, server: s}, SimulationContext: func(*http.Request) *diagnostics.SimulationContext {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.current == nil {
			return nil
		}
		return &diagnostics.SimulationContext{RunID: s.current.Manifest.RunID, Scenario: s.current.Config.Preset, Step: "app-client"}
	}}
	workerContext, stopWorkers := context.WithCancel(ctx)
	s.stopWorkers = stopWorkers
	diagnosticHandler.StartCleanupWorker(workerContext)
	identityLimit := func(scope string, limit int, window time.Duration) func(http.Handler) http.Handler {
		return func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				id, _ := auth.GetUserIDFromContext(r.Context())
				if protection.Enforce(r.Context(), w, scope, id+":"+chi.URLParam(r, "id"), limit, window) {
					next.ServeHTTP(w, r)
				}
			})
		}
	}
	cfg := router.HandlersConfig{HealthCheck: pool.Ping, AuthMiddleware: a.AuthMiddleware, OptionalAuthMiddleware: a.OptionalAuthMiddleware, ScannerAuthMiddleware: auth.ScannerAuthMiddleware, OrganizerMiddleware: auth.RequireRole("organizer", "admin"), AdminMiddleware: auth.RequireRole("admin"), RateLimit: protection.Middleware, IdentityRateLimit: identityLimit,
		DiagnosticRateLimit: protection.Middleware("diagnostics_global", 1000, time.Hour), ReportClientError: diagnosticHandler.Ingest, ListClientErrors: diagnosticHandler.List,
		Login: a.Login, Register: a.HandleRegister, ForgotPassword: a.ForgotPassword, ResetPassword: a.ResetPassword,
		GetMe: u.HandleGetMe, UpdateMe: u.HandleUpdateMe, GetPublicProfile: social.HandleGetPublicProfile, SearchProfiles: social.HandleSearchProfiles,
		GetBillingDetails: u.HandleGetBillingDetails, SaveBillingDetails: u.HandleSaveBillingDetails, DeleteBillingDetails: u.HandleDeleteBillingDetails,
		GetSavedEvents: ev.HandleListSavedEvents, SaveEvent: ev.HandleSaveEvent, RemoveSavedEvent: ev.HandleRemoveSavedEvent, ListActivePromotions: pr.HandleListActive,
		ListEvents: ev.HandleListEvents, GetEventByID: ev.HandleGetEventByID, ListEventFeed: ev.HandleEventFeed, GetEventSocial: social.HandleGetEventSocial, GetEventAttendees: social.HandleGetEventAttendees, UpdateEventRsvp: social.HandleUpdateEventRsvp, DeleteEventRsvp: social.HandleDeleteEventRsvp,
		GetEventUpdates: ev.HandleGetEventUpdates, GetOrganizerUpdates: ev.HandleGetOrganizerUpdates,
		CreateEvent: ev.HandleCreateEvent, EditEvent: ev.HandleEditEvent, DeleteEvent: ev.HandleDeleteEvent,
		GetEventWithStats: ev.HandleGetEventWithStats, ListEventsWithStats: ev.HandleListEventsWithStats, GetLiveEventsInArea: ev.HandleGetLiveEventsInArea,
		GetStudioOperations: ev.HandleGetStudioOperations,
		TouchStudioStation:  th.HandleTouchStudioStation,
		CreateEventUpdate:   ev.HandleCreateEventUpdate, DeleteEventUpdate: ev.HandleDeleteEventUpdate, GetEventBanner: s.fixtureMedia,
		GetEventLikes: ev.HandleEventLikes, SetEventLike: ev.HandleSetEventLike, AddComment: social.HandleAddComment, GetComments: social.HandleGetEventComments,
		FollowOrganizer: social.HandleFollowOrganizer, UnfollowOrganizer: social.HandleUnfollowOrganizer, ConnectWithFriend: social.HandleConnectWithFriend,
		GetOrganizerProfile: oh.HandleGetOrganizerProfile, GetOrganizerFinance: oh.HandleGetOrganizerFinance,
		SearchStudioDocuments:      oh.HandleSearchStudioDocuments,
		ListOrganizerVerifications: oh.HandleAdminListOrganizerVerifications, GetCommissions: oh.HandleAdminCommissions,
		ListPromotionPlans: pr.HandleListPlans, GetPromotionAvailability: pr.HandleAvailability, CreatePromotionCheckout: pr.HandleCreateCheckout, ListPromotionCampaigns: pr.HandleListCampaigns, TrackPromotionMetric: pr.HandleTrackMetric, ReconcilePromotionCheckout: pr.HandleReconcileCheckout, ListPromotionInvoiceAttention: pr.HandleAdminInvoiceAttention,
		Wardrobe:       (&wardrobe.Handler{Pool: pool}).Routes(),
		ListPromoCodes: ev.HandleListPromoCodes, CreatePromoCode: ev.HandleCreatePromoCode, DeactivatePromoCode: ev.HandleDeactivatePromoCode, ValidatePromoCode: checkout.HandleValidatePromoCode,
		GetFriends: social.HandleGetFriends, GetFriendRequests: social.HandleGetFriendRequests, SendFriendRequest: social.HandleSendFriendRequest, RespondToFriendRequest: social.HandleRespondToFriendRequest, RemoveFriend: social.HandleRemoveFriend, GetSocialFeed: social.HandleGetSocialFeed,
		ListNotifications: nh.HandleList, MarkAllNotificationsRead: nh.HandleMarkAllRead, MarkNotificationRead: nh.HandleMarkRead,
		Outings: (&outings.Handler{Pool: pool, Abuse: protection}).Routes(), GetEventTicketTypes: th.HandleGetTicketTypesForEvent, GetUserTickets: th.HandleGetUserTickets, GetUserOrders: th.HandleGetUserOrders, PurchaseTickets: checkout.HandleCreateCheckout, BookFreeTicket: checkout.HandleBookFreeTicket,
		ReconcileCheckout: checkout.HandleReconcileCheckout, ReconcilePaymentSheet: checkout.HandleReconcilePaymentSheet, CancelPaymentSheet: checkout.HandleCancelPaymentSheet, RecoverCheckout: checkout.HandleRecoverCheckout, StripeWebhook: webhook.HandleStripeConnectWebhook, StripeConnectWebhook: webhook.HandleStripeConnectWebhook,
		ValidateTicket: th.HandleValidateTicket, ListValidationEvents: th.HandleListValidationEvents, ListMyValidationScans: th.HandleListMyValidationScans, ListValidationScans: th.HandleListValidationScans, ListValidationStaff: th.HandleListValidationStaff, AddValidationStaff: th.HandleAddValidationStaff, RemoveValidationStaff: th.HandleRemoveValidationStaff, CreateOfflineSnapshot: th.HandleCreateOfflineSnapshot, SyncOfflineScans: th.HandleSyncOfflineScans,
		CreateTicketType: th.HandleCreateTicketType, CreateScannerAccess: th.HandleCreateScannerAccess, ListScannerAccess: th.HandleListScannerAccess, RevokeScannerAccess: th.HandleRevokeScannerAccess, CreateScannerSession: th.HandleCreateScannerSession, QuickValidateTicket: th.HandleQuickValidateTicket,
		UnlockTicket:     checkout.HandleUnlockTicket,
		CreateInvitation: th.HandleCreateInvitation, ListInvitations: th.HandleListInvitations, RevokeInvitation: th.HandleRevokeInvitation, DeleteInvitation: th.HandleDeleteInvitation,
		ListHiddenCategories: u.HandleListHiddenCategories, HideEventCategory: u.HandleHideCategory, ShowEventCategory: u.HandleShowCategory,
		GetHomeGenres: u.HandleGetHomeGenres, SaveHomeGenres: u.HandleSaveHomeGenres,
	}
	// Unwired product areas report BLOCKED/501, never fake success. Keeping the
	// production router preserves its actual identity/IP/concurrency limits.
	value := reflect.ValueOf(&cfg).Elem()
	handlerType := reflect.TypeOf(http.HandlerFunc(nil))
	for i := 0; i < value.NumField(); i++ {
		f := value.Field(i)
		if f.Type() == handlerType && f.IsNil() {
			f.Set(reflect.ValueOf(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				router.RespondWithError(w, 501, "This product area is not part of the isolated simulator fixture")
			})))
		}
	}
	origins := []string{appURL, "http://localhost:8094", "http://127.0.0.1:8094"}
	for port := 8083; port <= 8089; port++ {
		origins = append(origins, fmt.Sprintf("http://localhost:%d", port), fmt.Sprintf("http://127.0.0.1:%d", port))
	}
	if err = os.Setenv("CORS_ALLOWED_ORIGINS", strings.Join(origins, ",")); err != nil {
		s.Close()
		return nil, err
	}
	api := router.SetupRouter(cfg)
	s.API = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		ip := net.ParseIP(host)
		if ip == nil || !ip.IsLoopback() && !ip.IsPrivate() {
			http.Error(w, "Local test network only", 403)
			return
		}
		if transport := r.Header.Get("X-Simulator-Transport"); transport != "" {
			if !ip.IsLoopback() || !hmac.Equal([]byte(transport), []byte(s.ControlToken)) {
				http.Error(w, "Invalid test transport", 403)
				return
			}
			s.mu.Lock()
			number, ok := s.actors[r.Header.Get("X-Simulator-Actor")]
			s.mu.Unlock()
			if !ok {
				http.Error(w, "Unknown fixture actor", 403)
				return
			}
			r.RemoteAddr = fmt.Sprintf("198.18.%d.%d:40000", number/250, (number%250)+1)
		}
		if strings.HasPrefix(r.URL.Path, "/__simulation/payment/") {
			s.Provider.CheckoutPage(w, r)
			return
		}
		if r.URL.Path == "/__simulation/identity" {
			for _, origin := range origins {
				if r.Header.Get("Origin") == origin {
					w.Header().Set("Access-Control-Allow-Origin", origin)
					w.Header().Set("Vary", "Origin")
				}
			}
			jsonResponse(w, 200, map[string]any{"testOnly": true, "environment": EnvironmentMarker, "paymentMode": "isolated-simulator", "database": "spottr_simulator"})
			return
		}
		api.ServeHTTP(w, r)
	})
	s.Engine = &Engine{APIURL: "http://127.0.0.1:" + apiPort(apiAddress) + "/api/v1", TransportToken: s.ControlToken, Provider: s.Provider, Client: &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	s.Engine.FixtureImage = s.fixtureImage
	s.Engine.AdvanceNight = func(ctx context.Context, r *Run) error {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx)
		result, err := tx.Exec(ctx, `UPDATE events SET start_time=now()-interval '2 hours',end_time=now()-interval '1 minute' WHERE id=$1 AND organizer_id=$2`, r.Manifest.EventID, r.Manifest.Organizer.ID)
		if err != nil {
			return err
		}
		if result.RowsAffected() != 1 {
			return errors.New("lifecycle fixture ownership mismatch")
		}
		if _, err = tx.Exec(ctx, `UPDATE outing_plans SET expires_at=now()-interval '1 minute' WHERE chosen_event_id=$1`, r.Manifest.EventID); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	if err := s.restoreInterrupted(ctx); err != nil {
		s.Close()
		return nil, err
	}
	return s, nil
}
func apiPort(address string) string { _, port, _ := net.SplitHostPort(address); return port }
func (s *Server) Close() {
	if s.stopWorkers != nil {
		s.stopWorkers()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	s.mu.Lock()
	run := s.current
	s.mu.Unlock()
	if run != nil {
		run.mu.Lock()
		stop := run.cancel
		run.mu.Unlock()
		if stop != nil {
			stop()
			select {
			case <-run.done:
			case <-ctx.Done():
			}
		}
	}
	if s.apiServer != nil {
		_ = s.apiServer.Shutdown(ctx)
	}
	if s.controlServer != nil {
		_ = s.controlServer.Shutdown(ctx)
	}
	if s.Provider != nil {
		s.Provider.Close()
	}
	if s.Pool != nil {
		s.Pool.Close()
	}
}
func (s *Server) Serve(ctx context.Context) error {
	// A duplicate launcher must not overwrite the running server's private
	// session file before discovering that its ports are already occupied.
	apiListener, err := net.Listen("tcp", s.APIAddress)
	if err != nil {
		return err
	}
	defer apiListener.Close()
	controlListener, err := net.Listen("tcp", s.ControlAddress)
	if err != nil {
		return err
	}
	defer controlListener.Close()
	s.apiServer = &http.Server{Addr: s.APIAddress, Handler: s.API, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 32 << 10}
	s.controlServer = &http.Server{Addr: s.ControlAddress, Handler: s.controlRoutes(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	private := map[string]string{"controlURL": "http://" + s.ControlAddress, "token": s.ControlToken, "apiURL": s.PublicAPIURL + "/api/v1"}
	body, _ := json.Marshal(private)
	if err := os.WriteFile(filepath.Join(s.Dir, "session.json"), body, 0600); err != nil {
		return err
	}
	errs := make(chan error, 2)
	go func() { errs <- s.apiServer.Serve(apiListener) }()
	go func() { errs <- s.controlServer.Serve(controlListener) }()
	select {
	case <-ctx.Done():
		return nil
	case err := <-errs:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}
func (s *Server) Prepare(ctx context.Context, c Config) (*Run, error) {
	if err := c.Validate(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	if s.preparing || s.current != nil {
		s.mu.Unlock()
		return nil, errors.New("clean up the previous run before preparing another")
	}
	s.preparing = true
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.preparing = false; s.mu.Unlock() }()
	m, password, err := seedRun(ctx, s.Pool, c)
	if err != nil {
		return nil, err
	}
	run := newRun(m, password, c, diagnostics.PostgresStore{Pool: s.Pool}, filepath.Join(s.Dir, "reports"))
	s.injectIncident(run, c.Incident)
	s.mu.Lock()
	s.current = run
	counter := 0
	for _, a := range append(append(append(append([]Actor{}, m.Actors...), m.Validators...), m.organizers()...), m.Admin) {
		counter++
		s.actors[a.ID] = counter
	}
	s.mu.Unlock()
	run.log("fixtures", "Prepared accounts, friendship fixtures and two isolated events")
	return run, nil
}
func (s *Server) Start(webOwner bool) error {
	s.mu.Lock()
	r := s.current
	s.mu.Unlock()
	if r == nil {
		return errors.New("prepare first")
	}
	r.mu.Lock()
	if r.report.State != "PREPARED" {
		r.mu.Unlock()
		return errors.New("run has already started")
	}
	budget := time.Duration(r.Config.DurationSeconds) * time.Second
	if r.Config.Preset == "total" {
		budget += 30 * time.Second
	}
	ctx, cancel := context.WithCancel(context.Background())
	if r.Config.Preset != "total" || r.Config.DurationSeconds > 0 {
		cancel()
		ctx, cancel = context.WithTimeout(context.Background(), budget)
	}
	if r.Config.Preset == "total" {
		r.totalFinish = make(chan struct{}, 1)
	}
	r.cancel = cancel
	r.webOwner = webOwner
	r.heartbeat = time.Now()
	now := time.Now().UTC()
	r.report.StartedAt = &now
	r.report.State = "RUNNING"
	r.mu.Unlock()
	go func() {
		defer close(r.done)
		err := error(nil)
		if r.Config.Preset == "interactive" {
			err = s.Engine.Interactive(ctx, r)
		} else if r.Config.Preset == "total" {
			err = s.Engine.Total(ctx, r)
		} else {
			err = s.Engine.Automated(ctx, r)
		}
		r.waitFor("")
		r.mu.Lock()
		r.interrupted = ctx.Err() != nil
		r.mu.Unlock()
		drainCtx, drainCancel := context.WithTimeout(context.Background(), 15*time.Second)
		if drainErr := s.Provider.DrainPaid(drainCtx); drainErr != nil {
			r.problem("paid-confirmation-drain")
			if err == nil {
				err = drainErr
			}
		}
		drainCancel()
		s.reconcile(r)
		r.mu.Lock()
		state := "PASS"
		if ctx.Err() != nil {
			state = "ABORTED"
			if ctx.Err() == context.DeadlineExceeded {
				state = "INCOMPLETE"
			}
		} else if err != nil || r.report.UnexpectedFailures > 0 || r.report.DiagnosticsFailed > 0 {
			state = "FAIL"
			if errors.Is(err, errRateLimited) && r.report.UnexpectedFailures == 0 {
				state = "INCOMPLETE"
			}
		}
		state = stateForChecks(state, r.report.Checks, ctx.Err() != nil)
		if r.Config.Preset == "total" && ctx.Err() == nil {
			for _, row := range r.report.Coverage {
				if row.Failed > 0 {
					state = "FAIL"
				} else if (row.Status == "NOT_RUN" || row.Status == "LIMITED") && state == "PASS" {
					state = "INCOMPLETE"
				}
			}
		}
		if state == "PASS" && r.Config.Preset != "interactive" && r.Config.Preset != "total" && (r.report.CompletedActors < r.Config.People || r.report.DroppedArrivals > 0) {
			state = "INCOMPLETE"
		}
		r.report.State = state
		end := time.Now().UTC()
		r.report.FinishedAt = &end
		r.mu.Unlock()
		cancel()
		if err != nil {
			r.log("runner", "Stopped without claiming a successful full run")
		}
		if err := r.persist(); err != nil {
			r.problem("report-storage")
			r.mu.Lock()
			r.report.State = "FAIL"
			r.mu.Unlock()
		}
	}()
	go func() {
		timer := time.NewTicker(5 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-r.done:
				return
			case <-ctx.Done():
				return
			case <-timer.C:
				expired := r.consoleExpired(time.Now())
				if expired {
					r.log("watchdog", "Console disconnected: stopping new work")
					cancel()
					return
				}
			}
		}
	}()
	return nil
}
func (s *Server) reconcile(r *Run) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	eventIDs := []string{}
	ownerIDs := []string{}
	for _, owner := range r.Manifest.organizers() {
		ownerIDs = append(ownerIDs, owner.ID)
	}
	rows, scopeErr := s.Pool.Query(ctx, `SELECT id::text FROM events WHERE organizer_id=ANY($1::uuid[])`, ownerIDs)
	if scopeErr != nil {
		r.check("reconcile-scope", false, "Cannot read run event scope")
		return
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			r.check("reconcile-scope", false, "Cannot read run events")
			return
		}
		eventIDs = append(eventIDs, id)
	}
	rows.Close()
	checks := []struct{ name, sql, detail string }{{"inventory", `SELECT count(*)=0 FROM ticket_types WHERE event_id=$1 AND (tickets_sold>capacity OR tickets_sold<0)`, "No overselling or negative stock"}, {"unpaid-tickets", `SELECT count(*)=0 FROM tickets t JOIN orders o ON o.id=t.order_id WHERE o.event_id=$1 AND o.status<>'completed'`, "No tickets issued from unpaid checkouts"}, {"legacy-event-chat", `SELECT count(*)=0 FROM event_safety_groups WHERE event_id=$1`, "The retired automatic party chat was not recreated"}}
	for _, check := range checks {
		var passed bool
		err := s.Pool.QueryRow(ctx, strings.ReplaceAll(check.sql, "=$1", "=ANY($1::uuid[])"), eventIDs).Scan(&passed)
		r.check(check.name, err == nil && passed, check.detail)
	}
	additional := []struct{ name, sql, detail string }{
		{"fulfilled-quantities", `SELECT NOT EXISTS(SELECT 1 FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.event_id=$1 AND o.status='completed' AND i.quantity<>(SELECT count(*) FROM tickets t WHERE t.order_id=i.order_id AND t.ticket_type_id=i.ticket_type_id))`, "Each completed item issued exactly its purchased quantity, including webhook retries"},
		{"reservation-accounting", `SELECT NOT EXISTS(SELECT 1 FROM ticket_types tt WHERE tt.event_id=$1 AND tt.tickets_sold<>COALESCE((SELECT sum(i.quantity) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.ticket_type_id=tt.id AND o.status IN('pending','completed')),0))`, "Stock counters equal completed sales plus active reservations"},
		{"scanner-audit", `SELECT NOT EXISTS(SELECT 1 FROM tickets t JOIN orders o ON o.id=t.order_id WHERE o.event_id=$1 AND t.is_validated AND (t.validated_at IS NULL OR t.validated_by_user_id IS NULL))`, "Each admitted ticket retains a timestamp and responsible validator"},
		{"single-source", `SELECT NOT EXISTS(SELECT 1 FROM friend_group_messages m JOIN outing_plans p ON p.id=m.outing_id WHERE p.chosen_event_id=$1 AND m.outing_context->>'referenceMessageId'=m.id::text GROUP BY m.outing_id,m.event_id HAVING count(*)>1)`, "No duplicate full event reference in the same outing"},
	}
	for _, check := range additional {
		var passed bool
		err := s.Pool.QueryRow(ctx, strings.ReplaceAll(check.sql, "=$1", "=ANY($1::uuid[])"), eventIDs).Scan(&passed)
		r.check(check.name, err == nil && passed, check.detail)
	}
	values, err := s.achievedCounts(ctx, r)
	if err != nil {
		r.check("achieved-counts", false, "Could not reconcile achieved counts")
	}
	r.mu.Lock()
	r.report.Achieved = values
	r.report.Phase = "reconciled"
	pending := len(r.pendingIncidents)
	r.mu.Unlock()
	if pending == 0 || !r.interrupted {
		r.check("incident-exercised", pending == 0, "Every requested incident reached its injection point")
	} else {
		r.log("incident-not-reached", "Run was interrupted before all requested incidents")
	}
	if r.Snapshot().CompletedActors == r.Config.People {
		r.check("paid-and-scanned", values["ticketsIssued"] > 0 && values["ticketsScanned"] > 0, "A full run exercised fulfillment and entrance, not just browsing")
	}
	var requests int
	for _, entry := range r.Snapshot().Operations {
		requests += entry.Count
	}
	r.check("nonempty-run", requests > 0, "Zero-operation runs cannot pass")
}
func (s *Server) Stop() error {
	s.mu.Lock()
	r := s.current
	s.mu.Unlock()
	if r == nil {
		return errors.New("no active run")
	}
	r.mu.Lock()
	stop := r.cancel
	if r.Config.Preset == "total" && r.report.State == "RUNNING" {
		select {
		case r.totalFinish <- struct{}{}:
		default:
		}
		r.mu.Unlock()
		return nil
	}
	r.mu.Unlock()
	if stop != nil {
		stop()
	}
	return nil
}
func (s *Server) Cleanup(ctx context.Context) error {
	s.mu.Lock()
	r := s.current
	s.mu.Unlock()
	if r == nil {
		return errors.New("no prepared run")
	}
	r.mu.Lock()
	state := r.report.State
	r.mu.Unlock()
	if state == "RUNNING" {
		return errors.New("stop and await reconciliation before cleanup")
	}
	if err := r.persist(); err != nil {
		return err
	}
	if err := cleanupRun(ctx, s.Pool, r.Manifest); err != nil {
		return err
	}
	s.mu.Lock()
	s.current = nil
	s.actors = map[string]int{}
	s.Provider.Reset()
	s.mu.Unlock()
	return nil
}

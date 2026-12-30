package router

import (
	"context"
	"log"
	"net/http"
	"time"

	"os"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
)

// HandlersConfig colectează toate funcțiile HTTP și middleware-urile necesare.
type HandlersConfig struct {
	AdminGuard  func(http.Handler) http.Handler
	AdminRoutes func(chi.Router)
	Wardrobe    http.Handler
	Outings     http.Handler
	// HealthCheck verifies critical dependencies before the load balancer accepts the task.
	HealthCheck func(context.Context) error

	// Middleware-uri de autentificare și autorizare
	AuthMiddleware         func(http.Handler) http.Handler
	OptionalAuthMiddleware func(http.Handler) http.Handler
	ScannerAuthMiddleware  func(http.Handler) http.Handler
	OrganizerMiddleware    func(http.Handler) http.Handler // RequireRole("organizer", "admin")
	AdminMiddleware        func(http.Handler) http.Handler // RequireRole("admin")
	RateLimit              func(scope string, limit int, window time.Duration) func(http.Handler) http.Handler
	IdentityRateLimit      func(scope string, limit int, window time.Duration) func(http.Handler) http.Handler
	DiagnosticRateLimit    func(http.Handler) http.Handler
	ReportClientError      http.HandlerFunc
	ListClientErrors       http.HandlerFunc

	// Auth
	Register             http.HandlerFunc
	Activate             http.HandlerFunc
	Login                http.HandlerFunc
	GoogleLogin          http.HandlerFunc
	GoogleCallback       http.HandlerFunc
	SearchSpotifyArtists http.HandlerFunc
	SearchPlaces         http.HandlerFunc
	GetPlaceDetails      http.HandlerFunc
	ForgotPassword       http.HandlerFunc
	ResetPassword        http.HandlerFunc

	// Users
	GetMe                                    http.HandlerFunc
	UpdateMe                                 http.HandlerFunc
	DeleteMe                                 http.HandlerFunc
	UploadUserAvatar                         http.HandlerFunc
	GetUserTickets                           http.HandlerFunc
	WalletIssue, WalletDownload, WalletApple http.HandlerFunc
	GetUserOrders                            http.HandlerFunc
	RequestRescheduleRefund                  http.HandlerFunc
	GetSavedEvents                           http.HandlerFunc
	ListNotifications                        http.HandlerFunc
	GetNotification                          http.HandlerFunc
	PushConfig                               http.HandlerFunc
	RegisterPush                             http.HandlerFunc
	UnregisterPush                           http.HandlerFunc
	MarkAllNotificationsRead                 http.HandlerFunc
	MarkNotificationRead                     http.HandlerFunc
	ListHiddenCategories                     http.HandlerFunc
	GetHomeGenres                            http.HandlerFunc
	SaveHomeGenres                           http.HandlerFunc
	HideEventCategory                        http.HandlerFunc
	ShowEventCategory                        http.HandlerFunc
	GetBillingDetails                        http.HandlerFunc
	SaveBillingDetails                       http.HandlerFunc
	DeleteBillingDetails                     http.HandlerFunc
	GetEventSafetyGroup                      http.HandlerFunc
	CreateEventSafetyGroup                   http.HandlerFunc
	InviteEventSafetyGroup                   http.HandlerFunc
	RespondEventSafetyGroup                  http.HandlerFunc
	SendSafetyGroupMessage                   http.HandlerFunc
	SendSafetyGroupHelp                      http.HandlerFunc
	ResolveSafetyGroupHelp                   http.HandlerFunc

	VenueList, VenuePublic, VenueMine, VenueWorkspace, VenueChange http.HandlerFunc
	// Events
	CreateEvent                    http.HandlerFunc
	ListEvents                     http.HandlerFunc
	ListEventFeed                  http.HandlerFunc
	GetEventLikes                  http.HandlerFunc
	SetEventLike                   http.HandlerFunc
	GetEventByID                   http.HandlerFunc
	GetEventWithStats              http.HandlerFunc
	GetStudioOperations            http.HandlerFunc
	GetLiveEventsInArea            http.HandlerFunc
	DeleteEvent                    http.HandlerFunc
	EditEvent                      http.HandlerFunc
	ListEventsWithStats            http.HandlerFunc
	UploadEventBanner              http.HandlerFunc
	UploadOrganizerUpdateImage     http.HandlerFunc
	GetEventBanner                 http.HandlerFunc
	GetEventUpdates                http.HandlerFunc
	GetOrganizerUpdates            http.HandlerFunc
	CreateEventUpdate              http.HandlerFunc
	DeleteEventUpdate              http.HandlerFunc
	SaveEvent                      http.HandlerFunc
	RemoveSavedEvent               http.HandlerFunc
	StripeWebhook                  http.HandlerFunc
	StripeConnectWebhook           http.HandlerFunc
	StripeAccountsWebhook          http.HandlerFunc
	ReconcileCheckout              http.HandlerFunc
	ReconcilePaymentSheet          http.HandlerFunc
	CancelPaymentSheet             http.HandlerFunc
	RecoverCheckout                http.HandlerFunc
	CreateStripeAccountLink        http.HandlerFunc
	GetStripeAccountStatus         http.HandlerFunc
	CreateStripeLoginLink          http.HandlerFunc
	DisconnectStripeAccount        http.HandlerFunc
	GetEventSocial                 http.HandlerFunc
	UpdateEventRsvp                http.HandlerFunc
	DeleteEventRsvp                http.HandlerFunc
	ListPromoCodes                 http.HandlerFunc
	CreatePromoCode                http.HandlerFunc
	DeactivatePromoCode            http.HandlerFunc
	ValidatePromoCode              http.HandlerFunc
	ListPromotionPlans             http.HandlerFunc
	GetPromotionAvailability       http.HandlerFunc
	CreatePromotionCheckout        http.HandlerFunc
	ReconcilePromotionCheckout     http.HandlerFunc
	ListPromotionCampaigns         http.HandlerFunc
	ListActivePromotions           http.HandlerFunc
	TrackPromotionMetric           http.HandlerFunc
	CreateEventCancellationRequest http.HandlerFunc
	GetEventCancellationRequest    http.HandlerFunc
	ListEventCancellationRequests  http.HandlerFunc
	ApproveEventCancellation       http.HandlerFunc
	RejectEventCancellation        http.HandlerFunc
	RetryEventCancellation         http.HandlerFunc
	ListOrganizerRefundAttention   http.HandlerFunc
	ReconcileOrganizerRefund       http.HandlerFunc
	ListAdminRefundAttention       http.HandlerFunc
	ReconcileAdminRefund           http.HandlerFunc
	StudioRefund, AdminCost        http.HandlerFunc
	ListPromotionInvoiceAttention  http.HandlerFunc

	// Interactions / Checkins
	CreateCheckIn http.HandlerFunc
	DeleteCheckIn http.HandlerFunc

	// Comments
	AddComment  http.HandlerFunc
	GetComments http.HandlerFunc

	// Friends
	GetFriends             http.HandlerFunc
	SendFriendRequest      http.HandlerFunc
	RespondToFriendRequest http.HandlerFunc
	RemoveFriend           http.HandlerFunc
	GetFriendRequests      http.HandlerFunc
	ConnectWithFriend      http.HandlerFunc
	SearchProfiles         http.HandlerFunc
	GetPublicProfile       http.HandlerFunc
	FollowOrganizer        http.HandlerFunc
	UnfollowOrganizer      http.HandlerFunc
	GetEventAttendees      http.HandlerFunc
	GetSocialFeed          http.HandlerFunc

	// Organizer
	GetOrganizerProfile         http.HandlerFunc
	CreateOrganizerProfile      http.HandlerFunc
	ListOrganizerVerifications  http.HandlerFunc
	AdminOrganizerDirectory     http.HandlerFunc
	AdminOrganizerDetail        http.HandlerFunc
	GetCommissions              http.HandlerFunc
	SetStandardCommission       http.HandlerFunc
	SetOrganizerCommission      http.HandlerFunc
	ReviewOrganizerVerification http.HandlerFunc
	AcceptOrganizerAgreement    http.HandlerFunc
	GetOrganizerFinance         http.HandlerFunc
	SearchStudioDocuments       http.HandlerFunc
	SearchStudioPayments        http.HandlerFunc
	ListPlatformInvoices        http.HandlerFunc
	GetInvoicingSettings        http.HandlerFunc
	GetInvoicingProviderOptions http.HandlerFunc
	SaveInvoicingSettings       http.HandlerFunc
	DeleteInvoicingSettings     http.HandlerFunc
	ListBillingInvoices         http.HandlerFunc
	RetryBillingInvoice         http.HandlerFunc

	// Tickets
	GetEventTicketTypes       http.HandlerFunc
	CreateTicketType          http.HandlerFunc
	PurchaseTickets           http.HandlerFunc
	UnlockTicket              http.HandlerFunc
	BookFreeTicket            http.HandlerFunc
	ValidateTicket            http.HandlerFunc
	ListValidationEvents      http.HandlerFunc
	ListMyValidationScans     http.HandlerFunc
	ListValidationScans       http.HandlerFunc
	TouchStudioStation        http.HandlerFunc
	StreamAdmissions          http.HandlerFunc
	SearchValidationTickets   http.HandlerFunc
	ValidateManualTicket      http.HandlerFunc
	ListValidationStaff       http.HandlerFunc
	AddValidationStaff        http.HandlerFunc
	RemoveValidationStaff     http.HandlerFunc
	CreateScannerAccess       http.HandlerFunc
	ListScannerAccess         http.HandlerFunc
	RevokeScannerAccess       http.HandlerFunc
	CreateScannerSession      http.HandlerFunc
	QuickValidateTicket       http.HandlerFunc
	QuickValidateManualTicket http.HandlerFunc
	CreateInvitation          http.HandlerFunc
	ListInvitations           http.HandlerFunc
	RevokeInvitation          http.HandlerFunc
	DeleteInvitation          http.HandlerFunc
	CreateOfflineSnapshot     http.HandlerFunc
	SyncOfflineScans          http.HandlerFunc
}

func SetupRouter(cfg HandlersConfig) http.Handler {
	allowedOrigins := []string{
		"http://localhost:3000",
		"http://localhost",
		"https://localhost",
		"capacitor://localhost",
	}

	if configuredOrigins := os.Getenv("CORS_ALLOWED_ORIGINS"); configuredOrigins != "" {
		for _, origin := range strings.Split(configuredOrigins, ",") {
			if origin = strings.TrimSpace(origin); origin != "" {
				allowedOrigins = append(allowedOrigins, origin)
			}
		}
	}

	r := chi.NewRouter()
	optionalAuthMiddleware := cfg.OptionalAuthMiddleware
	if optionalAuthMiddleware == nil {
		optionalAuthMiddleware = func(next http.Handler) http.Handler { return next }
	}

	r.Use(requestCorrelation)
	r.Use(func(next http.Handler) http.Handler {
		logged := middleware.Logger(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/api/v1/wallet/") {
				next.ServeHTTP(w, r)
				return
			}
			logged.ServeHTTP(w, r)
		})
	})
	r.Use(middleware.Recoverer)
	r.Use(middleware.Timeout(60 * time.Second))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type", "Idempotency-Key", "Cache-Control"},
		ExposedHeaders:   []string{"X-Request-ID", HomeCityHeader},
		AllowCredentials: true,
	}))

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		if cfg.HealthCheck != nil {
			ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
			defer cancel()
			if err := cfg.HealthCheck(ctx); err != nil {
				log.Printf("health check failed: %v", err)
				RespondWithJSON(w, http.StatusServiceUnavailable, map[string]string{
					"status": "unhealthy",
					"time":   time.Now().Format(time.RFC3339),
				})
				return
			}
		}

		RespondWithJSON(w, http.StatusOK, map[string]string{
			"status": "healthy",
			"time":   time.Now().Format(time.RFC3339),
		})
	})

	r.Route("/api/v1", func(r chi.Router) {
		rateLimit := cfg.RateLimit
		if rateLimit == nil {
			rateLimit = func(_ string, _ int, _ time.Duration) func(http.Handler) http.Handler {
				return func(next http.Handler) http.Handler { return next }
			}
		}
		identityLimit := cfg.IdentityRateLimit
		if identityLimit == nil {
			identityLimit = rateLimit
		}
		uploadSlots := concurrentRequests(8)
		r.Get("/media/*", cfg.GetEventBanner)
		if cfg.UnregisterPush != nil {
			r.With(rateLimit("push_unregister_ip", 60, time.Minute)).Post("/notifications/push/unregister", cfg.UnregisterPush)
		}
		r.Post("/stripe/webhook", cfg.StripeWebhook)
		r.Post("/stripe/connect/webhook", cfg.StripeConnectWebhook)
		if cfg.StripeAccountsWebhook != nil {
			r.Post("/stripe/connect/v2/webhook", cfg.StripeAccountsWebhook)
		}
		r.With(rateLimit("checkout_reconcile_ip", 30, 10*time.Minute)).Post("/checkout/reconcile", cfg.ReconcileCheckout)
		if cfg.ReportClientError != nil && cfg.DiagnosticRateLimit != nil {
			r.With(concurrentRequests(2), rateLimit("diagnostics_ip", 60, time.Hour), cfg.DiagnosticRateLimit).Post("/diagnostics/errors", cfg.ReportClientError)
		}
		r.With(rateLimit("payment_sheet_reconcile_ip", 60, 10*time.Minute)).Post("/checkout/payment-sheet/reconcile", cfg.ReconcilePaymentSheet)
		r.With(rateLimit("payment_sheet_cancel_ip", 20, 10*time.Minute)).Post("/checkout/payment-sheet/cancel", cfg.CancelPaymentSheet)
		r.With(rateLimit("scanner_session_ip", 10, 15*time.Minute)).Post("/ticket-validation/quick-access/session", cfg.CreateScannerSession)
		r.Group(func(r chi.Router) {
			if cfg.ScannerAuthMiddleware != nil {
				r.Use(cfg.ScannerAuthMiddleware)
			}
			r.With(identityLimit("scanner_validate", 240, time.Minute)).Post("/ticket-validation/quick-access/validate", cfg.QuickValidateTicket)
			r.With(identityLimit("scanner_code", 30, time.Minute)).Post("/ticket-validation/quick-access/validate-code", cfg.QuickValidateManualTicket)
		})

		if cfg.WalletDownload != nil {
			r.With(rateLimit("wallet_download", 60, time.Minute)).Get("/wallet/download", cfg.WalletDownload)
			r.Route("/wallet/apple/v1", func(r chi.Router) {
				r.Use(rateLimit("wallet_updates", 180, time.Minute))
				r.Get("/passes/{type}/{serial}", cfg.WalletApple)
				r.Get("/devices/{device}/registrations/{type}", cfg.WalletApple)
				r.Post("/devices/{device}/registrations/{type}/{serial}", cfg.WalletApple)
				r.Delete("/devices/{device}/registrations/{type}/{serial}", cfg.WalletApple)
				r.Post("/log", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) })
			})
		}
		// --- AUTH (Public) ---
		r.Route("/auth", func(r chi.Router) {
			r.With(rateLimit("auth_login_ip", 20, 15*time.Minute)).Post("/login", cfg.Login)
			if cfg.GoogleLogin != nil && cfg.GoogleCallback != nil {
				r.With(rateLimit("auth_google_ip", 30, 10*time.Minute)).Get("/google", cfg.GoogleLogin)
				r.With(rateLimit("auth_google_callback_ip", 30, 10*time.Minute)).Get("/google/callback", cfg.GoogleCallback)
			}
			r.With(rateLimit("auth_register_ip", 5, time.Hour)).Post("/register", cfg.Register)
			r.With(rateLimit("auth_forgot_ip", 10, time.Hour)).Post("/forgot-password", cfg.ForgotPassword)
			r.With(rateLimit("auth_reset_ip", 10, 15*time.Minute)).Post("/reset-password", cfg.ResetPassword)
			if cfg.Activate != nil {
				r.With(rateLimit("auth_activate_ip", 20, 15*time.Minute)).Get("/activate", cfg.Activate)
			}
		})

		r.Route("/profiles", func(r chi.Router) {
			r.With(optionalAuthMiddleware).Get("/search", cfg.SearchProfiles)
			r.With(optionalAuthMiddleware).Get("/{id}", cfg.GetPublicProfile)
		})

		if cfg.SearchSpotifyArtists != nil {
			r.Get("/spotify/search", cfg.SearchSpotifyArtists)
		}

		// --- EVENTS: Citire publică (nu necesită autentificare) ---
		if cfg.ListEventFeed != nil {
			r.With(rateLimit("event_feed_read_ip", 240, time.Minute), optionalAuthMiddleware).Get("/event-feed", cfg.ListEventFeed)
		}
		r.Route("/events", func(r chi.Router) {
			if cfg.GetEventLikes != nil {
				r.With(rateLimit("event_likes_read_ip", 240, time.Minute), optionalAuthMiddleware).Get("/{id}/likes", cfg.GetEventLikes)
			}
			r.With(optionalAuthMiddleware).Get("/", cfg.ListEvents)
			r.With(optionalAuthMiddleware).Get("/map", cfg.GetLiveEventsInArea)
			r.With(optionalAuthMiddleware).Get("/{id}", cfg.GetEventByID)
			r.With(optionalAuthMiddleware).Get("/{id}/social", cfg.GetEventSocial)
			r.With(optionalAuthMiddleware).Get("/{id}/attendees", cfg.GetEventAttendees)
			r.Get("/{id}/updates", cfg.GetEventUpdates)
			r.Get("/{id}/comments", cfg.GetComments)
			r.Get("/{id}/ticket-types", cfg.GetEventTicketTypes)
			if cfg.UnlockTicket != nil {
				r.With(rateLimit("ticket_unlock_ip", 15, 10*time.Minute), optionalAuthMiddleware).Post("/{id}/tickets/unlock", cfg.UnlockTicket)
			}
			r.With(rateLimit("promo_validate_ip", 30, 10*time.Minute)).Post("/{id}/promo-code/validate", cfg.ValidatePromoCode)
			// Shared venue networks are protected by a broad IP budget. The handler
			// separately enforces the much smaller buyer/event and inventory caps.
			r.With(rateLimit("checkout_create_ip", 3000, 10*time.Minute), optionalAuthMiddleware).Post("/{id}/tickets/purchase", cfg.PurchaseTickets)
		})
		r.With(optionalAuthMiddleware).Get("/promotions/active", cfg.ListActivePromotions)
		r.With(optionalAuthMiddleware).Post("/promotions/{id}/track", cfg.TrackPromotionMetric)
		if cfg.VenueList != nil {
			r.With(rateLimit("venue_list", 120, time.Minute), optionalAuthMiddleware).Get("/venues", cfg.VenueList)
			r.With(rateLimit("venue_read", 120, time.Minute)).Get("/venues/{id}", cfg.VenuePublic)
		}
		r.Get("/organizers/{id}/updates", cfg.GetOrganizerUpdates)

		// --- RUTE PROTEJATE: Utilizatori autentificați ---
		r.Group(func(r chi.Router) {
			if cfg.AuthMiddleware != nil {
				r.Use(cfg.AuthMiddleware)
			}

			if cfg.WalletIssue != nil {
				r.With(identityLimit("wallet_issue", 20, time.Minute)).Get("/tickets/{id}/wallet", cfg.WalletIssue)
			}
			// --- USERS ---
			if cfg.RecoverCheckout != nil {
				r.With(identityLimit("checkout_recovery", 30, 10*time.Minute)).Post("/checkout/recover", cfg.RecoverCheckout)
			}
			r.Route("/users", func(r chi.Router) {
				if cfg.VenueMine != nil && cfg.AuthMiddleware != nil {
					r.With(identityLimit("venue_mine", 120, time.Minute)).Get("/me/venues", cfg.VenueMine)
					r.With(identityLimit("venue_space", 120, time.Minute)).Get("/me/venues/{id}", cfg.VenueWorkspace)
					r.With(identityLimit("venue_write", 45, time.Minute)).Post("/me/venues", cfg.VenueChange)
				}
				r.Get("/me", cfg.GetMe)
				r.Put("/me", cfg.UpdateMe)
				r.With(rateLimit("account_delete_ip", 5, time.Hour)).Delete("/me", cfg.DeleteMe)
				r.With(identityLimit("media_upload", 30, time.Minute), uploadSlots).Post("/me/avatar", cfg.UploadUserAvatar)
				r.Get("/me/tickets", cfg.GetUserTickets)
				r.Get("/me/orders", cfg.GetUserOrders)
				if cfg.RequestRescheduleRefund != nil {
					r.With(identityLimit("reschedule_refund", 10, time.Minute)).Post("/me/orders/{id}/reschedule-refund", cfg.RequestRescheduleRefund)
				}
				r.Get("/me/saved-events", cfg.GetSavedEvents)
				r.Get("/me/hidden-categories", cfg.ListHiddenCategories)
				r.Get("/me/home-genres", cfg.GetHomeGenres)
				r.Put("/me/home-genres", cfg.SaveHomeGenres)
				r.Post("/me/hidden-categories", cfg.HideEventCategory)
				r.Delete("/me/hidden-categories/{category}", cfg.ShowEventCategory)
				r.Get("/me/billing-details", cfg.GetBillingDetails)
				r.Put("/me/billing-details", cfg.SaveBillingDetails)
				r.Delete("/me/billing-details", cfg.DeleteBillingDetails)
			})

			r.Route("/notifications", func(r chi.Router) {
				r.Get("/", cfg.ListNotifications)
				if cfg.PushConfig != nil {
					r.Get("/push", cfg.PushConfig)
					r.With(identityLimit("push_register_user", 120, time.Hour)).Put("/push", cfg.RegisterPush)
					r.Get("/{id}", cfg.GetNotification)
				}
				r.Post("/read-all", cfg.MarkAllNotificationsRead)
				r.Post("/{id}/read", cfg.MarkNotificationRead)
			})

			// --- INTERACȚIUNI EVENIMENTE (orice utilizator autentificat) ---
			if cfg.Wardrobe != nil {
				r.With(identityLimit("wardrobe", 300, time.Minute)).Mount("/wardrobe", cfg.Wardrobe)
			}
			if cfg.Outings != nil {
				r.With(identityLimit("outings", 180, time.Minute)).Mount("/outings", cfg.Outings)
			}
			r.Post("/events/{id}/check-in", cfg.CreateCheckIn)
			if cfg.SetEventLike != nil {
				r.With(rateLimit("event_like_write_ip", 300, time.Minute), identityLimit("event_like_write_user", 60, time.Minute)).Put("/events/{id}/likes", cfg.SetEventLike)
				r.With(rateLimit("event_like_write_ip", 300, time.Minute), identityLimit("event_like_write_user", 60, time.Minute)).Delete("/events/{id}/likes", cfg.SetEventLike)
			}
			r.With(rateLimit("free_ticket_booking_ip", 3000, 10*time.Minute), identityLimit("free_ticket_booking_user", 20, 10*time.Minute)).Post("/events/{id}/tickets/book", cfg.BookFreeTicket)
			r.Post("/events/{id}/comments", cfg.AddComment)
			r.Post("/events/{id}/favorite", cfg.SaveEvent)
			r.Delete("/events/{id}/favorite", cfg.RemoveSavedEvent)
			r.Put("/events/{id}/rsvp", cfg.UpdateEventRsvp)
			r.Delete("/events/{id}/rsvp", cfg.DeleteEventRsvp)
			r.With(rateLimit("safety_group_read_ip", 30000, time.Minute)).Get("/events/{id}/safety-group", cfg.GetEventSafetyGroup)
			r.With(rateLimit("safety_group_create_ip", 600, time.Hour)).Post("/events/{id}/safety-group", cfg.CreateEventSafetyGroup)
			r.With(rateLimit("safety_group_invite_ip", 1200, time.Hour)).Post("/events/{id}/safety-group/invite", cfg.InviteEventSafetyGroup)
			r.With(rateLimit("safety_group_respond_ip", 1200, time.Hour)).Post("/events/{id}/safety-group/respond", cfg.RespondEventSafetyGroup)
			r.With(rateLimit("safety_group_message_ip", 600, time.Minute)).Post("/events/{id}/safety-group/messages", cfg.SendSafetyGroupMessage)
			// Venue Wi-Fi places many attendees behind one IP, so per-IP limits must
			// not block legitimate safety alerts. The handler also throttles help per user.
			r.With(rateLimit("safety_group_help_ip", 600, 5*time.Minute)).Post("/events/{id}/safety-group/help", cfg.SendSafetyGroupHelp)
			r.With(rateLimit("safety_group_help_resolved_ip", 600, 5*time.Minute)).Post("/events/{id}/safety-group/help-resolved", cfg.ResolveSafetyGroupHelp)

			// --- FRIENDS ---
			r.Route("/friends", func(r chi.Router) {
				r.Get("/", cfg.GetFriends)
				r.Post("/request/{userId}", cfg.SendFriendRequest)
				r.Put("/request/{userId}", cfg.RespondToFriendRequest)
				r.Delete("/{userId}", cfg.RemoveFriend)
				r.Post("/connect/{userId}", cfg.ConnectWithFriend)
				r.Get("/requests", cfg.GetFriendRequests)
			})

			r.Get("/feed", cfg.GetSocialFeed)
			r.Post("/organizers/{userId}/follow", cfg.FollowOrganizer)
			r.Delete("/organizers/{userId}/follow", cfg.UnfollowOrganizer)

			// Organizatorii isi gestioneaza echipa, iar conturile invitate valideaza doar evenimentele atribuite.
			r.Route("/dashboard/ticket-validation", func(r chi.Router) {
				r.Get("/events", cfg.ListValidationEvents)
				r.Get("/events/{id}/my-scans", cfg.ListMyValidationScans)
				r.With(identityLimit("scan_history", 120, time.Minute)).Get("/events/{id}/scans", cfg.ListValidationScans)
				if cfg.TouchStudioStation != nil {
					r.With(identityLimit("studio_station", 12, time.Minute)).Post("/events/{id}/presence", cfg.TouchStudioStation)
				}
				r.With(identityLimit("entry_stream", 12, time.Minute)).Get("/events/{id}/tickets/stream", cfg.StreamAdmissions)
				r.With(identityLimit("ticket_registry", 60, time.Minute)).Post("/events/{id}/tickets/search", cfg.SearchValidationTickets)
				r.With(identityLimit("ticket_code", 30, time.Minute)).Post("/events/{id}/tickets/validate-code", cfg.ValidateManualTicket)
				r.Get("/events/{id}/staff", cfg.ListValidationStaff)
				r.Post("/events/{id}/staff", cfg.AddValidationStaff)
				r.Delete("/events/{id}/staff/{userId}", cfg.RemoveValidationStaff)
				r.Get("/events/{id}/quick-access", cfg.ListScannerAccess)
				r.Post("/events/{id}/quick-access", cfg.CreateScannerAccess)
				r.Delete("/events/{id}/quick-access/{accessId}", cfg.RevokeScannerAccess)
				r.With(identityLimit("ticket_validate", 240, time.Minute)).Post("/events/{id}/tickets/validate", cfg.ValidateTicket)
				r.With(identityLimit("offline_snapshot", 10, time.Minute)).Post("/events/{id}/offline-snapshot", cfg.CreateOfflineSnapshot)
				r.With(identityLimit("offline_sync", 60, time.Minute), concurrentRequests(4)).Post("/events/{id}/offline-sync", cfg.SyncOfflineScans)
			})

			// --- ORGANIZER+ ONLY: Creare/ștergere evenimente ---
			r.Group(func(r chi.Router) {
				if cfg.OrganizerMiddleware != nil {
					r.Use(cfg.OrganizerMiddleware)
				}

				// --- ORGANIZER DASHBOARD ---
				if cfg.SearchPlaces != nil && cfg.GetPlaceDetails != nil {
					r.With(identityLimit("places_search", 60, time.Minute)).Get("/dashboard/places/autocomplete", cfg.SearchPlaces)
					r.With(identityLimit("places_details", 30, time.Minute)).Get("/dashboard/places/details", cfg.GetPlaceDetails)
				}
				r.With(identityLimit("media_upload", 30, time.Minute), uploadSlots).Post("/dashboard/uploads/event-banner", cfg.UploadEventBanner)
				r.With(identityLimit("media_upload", 30, time.Minute), uploadSlots).Post("/dashboard/uploads/organizer-update", cfg.UploadOrganizerUpdateImage)
				r.Route("/dashboard/events", func(r chi.Router) {
					r.Get("/", cfg.ListEventsWithStats)
					r.Post("/", cfg.CreateEvent)
					if cfg.DeleteEvent != nil {
						r.Delete("/{id}", cfg.DeleteEvent)
					}
					r.Post("/{id}", cfg.EditEvent)
					r.Get("/{id}", cfg.GetEventWithStats)
					if cfg.GetStudioOperations != nil {
						r.With(identityLimit("studio_operations", 60, time.Minute)).Get("/{id}/operations", cfg.GetStudioOperations)
					}
					r.Get("/{id}/cancellation-request", cfg.GetEventCancellationRequest)
					r.Post("/{id}/cancellation-request", cfg.CreateEventCancellationRequest)
					r.Post("/{id}/ticket-types", cfg.CreateTicketType)
					r.Get("/{id}/invitations", cfg.ListInvitations)
					r.Post("/{id}/invitations", cfg.CreateInvitation)
					r.Delete("/{id}/invitations/{invitationId}", cfg.RevokeInvitation)
					r.Delete("/{id}/invitations/{invitationId}/permanent", cfg.DeleteInvitation)
					r.Get("/{id}/promo-codes", cfg.ListPromoCodes)
					r.Post("/{id}/promo-codes", cfg.CreatePromoCode)
					r.Delete("/{id}/promo-codes/{promoId}", cfg.DeactivatePromoCode)
					r.Get("/{id}/updates", cfg.GetEventUpdates)
					r.Post("/{id}/updates", cfg.CreateEventUpdate)
					r.Delete("/{id}/updates/{updateId}", cfg.DeleteEventUpdate)
				})

				// --- ORGANIZER PROFILE ---
				if cfg.StudioRefund != nil {
					r.With(identityLimit("refund_preview", 30, time.Minute)).Get("/dashboard/finance/orders/{id}/refund", cfg.StudioRefund)
					r.With(identityLimit("refund_submit", 10, time.Minute)).Post("/dashboard/finance/orders/{id}/refund", cfg.StudioRefund)
				}
				r.Get("/dashboard/finance", cfg.GetOrganizerFinance)
				if cfg.SearchStudioPayments != nil {
					r.With(identityLimit("studio_payments", 120, time.Minute)).Post("/dashboard/finance/payments/search", cfg.SearchStudioPayments)
				}
				if cfg.SearchStudioDocuments != nil {
					r.With(identityLimit("studio_documents", 120, time.Minute)).Post("/dashboard/finance/documents/search", cfg.SearchStudioDocuments)
				}
				r.Get("/dashboard/finance/invoices", cfg.ListPlatformInvoices)
				r.Get("/dashboard/finance/refunds-attention", cfg.ListOrganizerRefundAttention)
				r.Post("/dashboard/finance/refunds-attention/{id}/reconcile", cfg.ReconcileOrganizerRefund)
				r.Get("/dashboard/invoicing/settings", cfg.GetInvoicingSettings)
				r.Post("/dashboard/invoicing/options", cfg.GetInvoicingProviderOptions)
				r.Put("/dashboard/invoicing/settings", cfg.SaveInvoicingSettings)
				r.Delete("/dashboard/invoicing/settings", cfg.DeleteInvoicingSettings)
				r.Get("/dashboard/invoicing/invoices", cfg.ListBillingInvoices)
				r.Post("/dashboard/invoicing/invoices/{id}/retry", cfg.RetryBillingInvoice)
				r.Get("/dashboard/promotions/plans", cfg.ListPromotionPlans)
				r.Get("/dashboard/promotions/availability", cfg.GetPromotionAvailability)
				r.Get("/dashboard/promotions", cfg.ListPromotionCampaigns)
				r.With(rateLimit("promotion_checkout_ip", 10, 10*time.Minute)).Post("/dashboard/promotions/checkout", cfg.CreatePromotionCheckout)
				if cfg.ReconcilePromotionCheckout != nil {
					r.With(rateLimit("promotion_reconcile_ip", 10, time.Minute)).Post("/dashboard/promotions/{id}/reconcile", cfg.ReconcilePromotionCheckout)
				}
				r.Post("/dashboard/organizer/profile", cfg.CreateOrganizerProfile)
				r.Get("/dashboard/organizer/profile/{id}", cfg.GetOrganizerProfile)
				r.Post("/dashboard/organizer/agreement", cfg.AcceptOrganizerAgreement)
				r.Post("/dashboard/stripe/account-link", cfg.CreateStripeAccountLink)
				r.Get("/dashboard/stripe/status", cfg.GetStripeAccountStatus)
				r.Post("/dashboard/stripe/login-link", cfg.CreateStripeLoginLink)
				r.Delete("/dashboard/stripe/account", cfg.DisconnectStripeAccount)

			})

			// --- ADMIN ONLY (Sprint 4: raportări, carantină) ---
			r.Group(func(r chi.Router) {
				if cfg.AdminMiddleware != nil {
					r.Use(cfg.AdminMiddleware)
				}
				if cfg.AdminGuard != nil && cfg.AdminRoutes != nil && cfg.AuthMiddleware != nil && cfg.AdminMiddleware != nil {
					r.Use(func(next http.Handler) http.Handler {
						strict := identityLimit("admin_mfa", 12, time.Minute)(next)
						ordinary := identityLimit("admin_console", 180, time.Minute)(next)
						return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
							if strings.HasSuffix(req.URL.Path, "/admin/access") {
								strict.ServeHTTP(w, req)
								return
							}
							ordinary.ServeHTTP(w, req)
						})
					})
					r.Use(cfg.AdminGuard)
					cfg.AdminRoutes(r)
				}
				r.Get("/admin/organizers", cfg.ListOrganizerVerifications)
				if cfg.AuthMiddleware != nil && cfg.AdminMiddleware != nil && cfg.AdminOrganizerDirectory != nil && cfg.AdminOrganizerDetail != nil {
					r.With(identityLimit("admin_directory", 60, time.Minute)).Post("/admin/organizer-directory", cfg.AdminOrganizerDirectory)
					r.With(identityLimit("admin_directory", 60, time.Minute)).Get("/admin/organizer-directory/{id}", cfg.AdminOrganizerDetail)
				}
				if cfg.AuthMiddleware != nil && cfg.AdminMiddleware != nil && cfg.GetCommissions != nil && cfg.SetStandardCommission != nil && cfg.SetOrganizerCommission != nil {
					r.Get("/admin/commissions", cfg.GetCommissions)
					r.Put("/admin/commissions/standard", cfg.SetStandardCommission)
					r.Put("/admin/organizers/{id}/commission", cfg.SetOrganizerCommission)
				}
				if cfg.ListClientErrors != nil && cfg.AuthMiddleware != nil && cfg.AdminMiddleware != nil {
					r.With(identityLimit("diagnostics_admin", 60, time.Minute)).Get("/admin/client-errors", cfg.ListClientErrors)
				}
				r.Patch("/admin/organizers/{id}/verification", cfg.ReviewOrganizerVerification)
				r.Get("/admin/event-cancellations", cfg.ListEventCancellationRequests)
				r.Post("/admin/event-cancellations/{id}/approve", cfg.ApproveEventCancellation)
				r.Post("/admin/event-cancellations/{id}/reject", cfg.RejectEventCancellation)
				r.Post("/admin/event-cancellations/{id}/retry", cfg.RetryEventCancellation)
				if cfg.AdminCost != nil {
					r.Get("/admin/refunds/{id}/cost", cfg.AdminCost)
					r.Post("/admin/refunds/{id}/cost", cfg.AdminCost)
				}
				r.Get("/admin/refunds-attention", cfg.ListAdminRefundAttention)
				r.Post("/admin/refunds-attention/{id}/reconcile", cfg.ReconcileAdminRefund)
				r.Get("/admin/promotion-invoices-attention", cfg.ListPromotionInvoiceAttention)
			})
		})
	})

	return r
}

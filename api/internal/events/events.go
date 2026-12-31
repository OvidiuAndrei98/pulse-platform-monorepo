package events

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/abuse"
	"pulse-api/internal/auth"
	"pulse-api/internal/cache"
	"pulse-api/internal/common"
	"pulse-api/internal/offers"
	"pulse-api/internal/organizer"
	"pulse-api/internal/router"
	"pulse-api/internal/venues"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Handler struct {
	Abuse         *abuse.Protection
	Queries       *db.Queries
	DB            *pgxpool.Pool
	lists         *cache.TTL[[]db.ListEventsRow]
	details       *cache.TTL[db.GetEventByIDRow]
	editorVersion atomic.Uint64
}

func NewHandler(queries *db.Queries, pool *pgxpool.Pool) *Handler {
	return &Handler{
		Queries: queries,
		DB:      pool,
		lists:   cache.New[[]db.ListEventsRow](256, 2*time.Second),
		details: cache.New[db.GetEventByIDRow](256, 2*time.Second),
	}
}

func publicationParams(status string, raw *string, endTime time.Time) (string, pgtype.Timestamptz, error) {
	if status != "draft" && status != "scheduled" && status != "published" {
		return "", pgtype.Timestamptz{}, fmt.Errorf("status invalid")
	}
	if status == "published" && !endTime.After(time.Now()) {
		return "", pgtype.Timestamptz{}, fmt.Errorf("un eveniment încheiat nu poate fi publicat")
	}
	if status != "scheduled" {
		return status, pgtype.Timestamptz{}, nil
	}
	if raw == nil || *raw == "" {
		return "", pgtype.Timestamptz{}, fmt.Errorf("data publicarii este obligatorie")
	}
	publishAt, err := time.Parse(time.RFC3339, *raw)
	if err != nil || !publishAt.After(time.Now()) {
		return "", pgtype.Timestamptz{}, fmt.Errorf("data publicarii trebuie sa fie in viitor")
	}
	if !publishAt.Before(endTime) {
		return "", pgtype.Timestamptz{}, fmt.Errorf("data publicarii trebuie sa fie inainte de finalul evenimentului")
	}
	return status, pgtype.Timestamptz{Time: publishAt, Valid: true}, nil
}

// StartEventExpiryWorker publishes scheduled events and archives ended events.
// Multiple API tasks can run this safely because the update is idempotent.
func (h *Handler) StartEventExpiryWorker(ctx context.Context) {
	expireEvents := func() {
		runCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		if err := h.Queries.CompleteEndedEvents(runCtx); err != nil {
			log.Printf("event expiry worker: %v", err)
		}
		if h.DB != nil {
			if err := (&venues.Handler{Pool: h.DB}).Sweep(runCtx); err != nil {
				log.Print("venue reconciliation deferred")
			}
		}
		publishedIDs, err := h.Queries.PublishDueEvents(runCtx)
		if err != nil {
			log.Printf("scheduled publishing worker: %v", err)
		} else {
			for _, eventID := range publishedIDs {
				if err := h.Queries.CreateOrganizerEventNotifications(runCtx, eventID); err != nil {
					log.Printf("scheduled event notification failed: %v", err)
				}
			}
		}
		if _, err := h.Queries.RemoveStaleEventBannerReferences(runCtx); err != nil {
			log.Printf("event banner stale reference cleanup: %v", err)
		} else if err := h.Queries.ReconcileLegacyEventBannerReferences(runCtx); err != nil {
			log.Printf("event banner registry reconciliation: %v", err)
		} else if _, err := h.Queries.ScheduleAllUnreferencedEventBannerAssets(runCtx); err != nil {
			log.Printf("event banner orphan scheduling: %v", err)
		}
		cancel()

		// Keep cleanup disabled through mixed-version deployments. Old API tasks
		// do not register banner references, so enable this only after they drain.
		if strings.EqualFold(strings.TrimSpace(os.Getenv("EVENT_BANNER_GC_ENABLED")), "true") {
			gcCtx, gcCancel := context.WithTimeout(ctx, 30*time.Second)
			defer gcCancel()
			if err := h.cleanupDueEventBanners(gcCtx, deleteStoredEventBanner); err != nil {
				log.Printf("event banner cleanup worker: %v", err)
			}
		}
	}

	go func() {
		expireEvents()
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				expireEvents()
			}
		}
	}()
}

// HandleCreateEvent - Creare atomică folosind structura curată de Request
func (h *Handler) HandleCreateEvent(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userIDStr, err := auth.GetUserIDFromContext(ctx)
	if err != nil {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	var organizerUUID pgtype.UUID
	if err := organizerUUID.Scan(userIDStr); err != nil || !organizerUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID utilizator invalid în token")
		return
	}

	var req CreateEventRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Request body invalid: "+err.Error())
		return
	}
	externalURL, err := externalTicketURL(req.ExternalTicketURL)
	if err != nil {
		router.RespondWithError(w, http.StatusBadRequest, err.Error())
		return
	}
	var vat pgtype.Numeric
	if externalURL.Valid {
		if len(req.TicketTypes) > 0 {
			router.RespondWithError(w, http.StatusBadRequest, "Alege fie bilete Spottr, fie un link extern pentru bilete")
			return
		}
		req.OrganizerAbsorbsServiceFee = false
	} else {
		vat, err = eventVAT(req.VATPercentage)
		if err != nil {
			router.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	profile, err := h.Queries.GetOrganizerProfile(ctx, organizerUUID)
	if err != nil || !organizer.IsVerified(profile) {
		router.RespondWithError(w, http.StatusForbidden, "Firma organizatorului trebuie validata inainte de crearea unui eveniment")
		return
	}
	hasPaidTickets := false
	for _, ticketType := range req.TicketTypes {
		if !validTicketFields(ticketType.Name, ticketType.Capacity) {
			router.RespondWithError(w, http.StatusBadRequest, "Numele sau capacitatea tipului de bilet este invalidă")
			return
		}
		if ticketType.PriceRon < 0 {
			router.RespondWithError(w, http.StatusBadRequest, "Pretul biletului nu poate fi negativ")
			return
		}
		hasPaidTickets = hasPaidTickets || ticketType.PriceRon > 0
	}
	if hasPaidTickets && !organizer.CanSellTickets(profile) {
		router.RespondWithError(w, http.StatusForbidden, "Configureaza Stripe inainte de a adauga bilete")
		return
	}
	if req.BannerUrl != "" {
		if _, ok := ownedEventBannerKey(req.BannerUrl, userIDStr); !ok {
			router.RespondWithError(w, http.StatusBadRequest, "Bannerul trebuie incarcat din contul organizatorului curent")
			return
		}
	}

	choice, ok := parseSelection(w, r, req.LocationSelection, req.GooglePlaceId)
	if !ok {
		return
	}
	if choice.Kind == "" && req.GooglePlaceId == "" {
		router.RespondWithError(w, http.StatusBadRequest, "Date incomplete: locația este obligatorie")
		return
	}

	if choice.Kind == "" && req.City == "" {
		router.RespondWithError(w, http.StatusBadRequest, "City is required")
		return
	}
	if req.Vibe == "" {
		router.RespondWithError(w, http.StatusBadRequest, "Vibe is required")
		return
	}
	startTime, endTime, validInterval := common.ParseTimeInterval(req.StartTime, req.EndTime)
	if !validInterval {
		router.RespondWithError(w, http.StatusBadRequest, "Intervalul evenimentului este invalid")
		return
	}
	status, publishAt, err := publicationParams(req.Status, req.PublishAt, endTime)
	if err != nil {
		router.RespondWithError(w, http.StatusBadRequest, err.Error())
		return
	}

	program, err := req.Program.encode(startTime, endTime)
	if err != nil {
		router.RespondWithError(w, http.StatusBadRequest, errInvalidProgram.Error())
		return
	}
	opens, closes, validAccess := admissionWindow(req.AccessStartsAt, req.AccessEndsAt, startTime, endTime, nil, req.Program)
	if !validAccess {
		router.RespondWithError(w, http.StatusBadRequest, "INVALID_ACCESS_WINDOW")
		return
	}
	if apiKey := os.Getenv("GOOGLE_MAPS_API_KEY"); apiKey != "" && choice.Kind == "" {
		if err := validateGooglePlaceID(ctx, req.GooglePlaceId, apiKey); err != nil {
			router.RespondWithError(w, http.StatusBadRequest, "Locația nu a putut fi verificată")
			return
		}
	}

	tx, err := h.DB.Begin(ctx)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Nu s-a putut iniția tranzacția")
		return
	}
	defer tx.Rollback(ctx)

	qtx := h.Queries.WithTx(tx)
	address, ok := choice.resolve(w, ctx, tx, eventLocation{&req.LocationName, &req.City, &req.GooglePlaceId, &req.Latitude, &req.Longitude, req.LocationAddress}, nil)
	if !ok {
		return
	}
	claimedBannerAsset, err := claimEventBannerAsset(ctx, qtx, organizerUUID, pgtype.UUID{}, req.BannerUrl)
	if errors.Is(err, errEventBannerAssetUnavailable) {
		router.RespondWithError(w, http.StatusBadRequest, "Bannerul nu mai este disponibil. Incarca-l din nou")
		return
	}
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul nu a putut fi rezervat")
		return
	}

	newEvent, err := qtx.CreateEvent(ctx, db.CreateEventParams{
		LocationAddress:            address,
		AccessStartsAt:             opens,
		AccessEndsAt:               closes,
		Program:                    program,
		VatPercentage:              vat,
		ExternalTicketUrl:          externalURL,
		OrganizerID:                organizerUUID,
		Title:                      req.Title,
		Description:                pgtype.Text{String: req.Description, Valid: req.Description != ""},
		Category:                   req.Category,
		BannerUrl:                  pgtype.Text{String: req.BannerUrl, Valid: req.BannerUrl != ""},
		GooglePlaceID:              req.GooglePlaceId,
		LocationName:               req.LocationName,
		City:                       req.City,
		Vibe:                       req.Vibe,
		OrganizerAbsorbsServiceFee: req.OrganizerAbsorbsServiceFee,
		Latitude:                   req.Latitude,
		Longitude:                  req.Longitude,
		StartTime:                  pgtype.Timestamptz{Time: startTime, Valid: true},
		EndTime:                    pgtype.Timestamptz{Time: endTime, Valid: true},
		Status:                     status,
		PublishAt:                  publishAt,
		MarkPublished:              status == "published",
	})
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la crearea evenimentului: "+err.Error())
		return
	}
	if !choice.save(w, ctx, tx, newEvent.ID) {
		return
	}
	if err := applyEventBannerReference(ctx, qtx, newEvent.ID, pgtype.UUID{}, claimedBannerAsset); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul evenimentului nu a putut fi salvat")
		return
	}

	for _, t := range req.TicketTypes {
		tStart, tEnd, validSales := common.ParseTimeInterval(t.StartSales, t.EndSales)
		if !validSales {
			router.RespondWithError(w, http.StatusBadRequest, "Intervalul de vanzare a biletului este invalid")
			return
		}

		sessions, err := req.Program.access(t.SessionIDs)
		if err != nil {
			router.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}
		tierID, err := qtx.CreateTicketType(ctx, db.CreateTicketTypeParams{
			SessionIds:  sessions,
			EventID:     newEvent.ID,
			Name:        t.Name,
			PriceRon:    t.PriceRon,
			Capacity:    t.Capacity,
			StartSales:  pgtype.Timestamptz{Time: tStart, Valid: true},
			EndSales:    pgtype.Timestamptz{Time: tEnd, Valid: true},
			Description: pgtype.Text{String: t.Description, Valid: t.Description != ""},
		})
		if err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Eroare la generarea biletelor")
			return
		}
		if err := offers.Save(ctx, tx, h.Abuse, newEvent.ID, tierID, t.Input); err != nil {
			router.RespondWithError(w, http.StatusBadRequest, offers.ErrInvalid.Error())
			return
		}
	}

	if err := saveEventLineup(ctx, qtx, newEvent.ID, organizerUUID, req.Lineup, false); err != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Lineup-ul nu a putut fi salvat: "+err.Error())
		return
	}

	if err := tx.Commit(ctx); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la salvarea tranzacției")
		return
	}
	h.editorVersion.Add(1)
	if newEvent.Status == "published" {
		if err := h.Queries.CreateOrganizerEventNotifications(ctx, newEvent.ID); err != nil {
			log.Printf("organizer event notification failed for event %s: %v", common.UUIDToString(newEvent.ID), err)
		}
	}

	createdEvent, err := h.Queries.GetEventWithStats(ctx, newEvent.ID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Evenimentul a fost creat, dar nu a putut fi reincarcat")
		return
	}

	// Răspunsul respectă contractul EventResponse, inclusiv lineup-ul nou creat.
	h.respondEdition(w, r, http.StatusCreated, MapFromDBGetEventWithStats(createdEvent), true)
}

// HandleEditEvent - Modificare eveniment
func (h *Handler) HandleEditEvent(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	var eventUUID pgtype.UUID
	if err := eventUUID.Scan(idStr); err != nil || !eventUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID invalid")
		return
	}

	var req EditEventRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Format JSON invalid: "+err.Error())
		return
	}
	externalURL, err := externalTicketURL(req.ExternalTicketURL)
	if err != nil {
		router.RespondWithError(w, http.StatusBadRequest, err.Error())
		return
	}
	var vat pgtype.Numeric
	if externalURL.Valid {
		if len(req.TicketTypes) > 0 {
			router.RespondWithError(w, http.StatusBadRequest, "Alege fie bilete Spottr, fie un link extern pentru bilete")
			return
		}
		req.OrganizerAbsorbsServiceFee = false
	} else {
		vat, err = eventVAT(req.VATPercentage)
		if err != nil {
			router.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	choice, ok := parseSelection(w, r, req.LocationSelection, req.GooglePlaceID)
	if !ok {
		return
	}
	if choice.Kind != "" && req.ExpectedUpdatedAt == nil {
		router.RespondWithError(w, 409, "EVENT_CONFIGURATION_CHANGED")
		return
	}
	if choice.Kind == "" && req.City == "" {
		router.RespondWithError(w, http.StatusBadRequest, "City is required")
		return
	}

	userID, err := auth.GetUserIDFromContext(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	existingEvent, err := h.Queries.GetEventForCheckout(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusNotFound, "Evenimentul nu a fost gasit")
		return
	}
	if common.UUIDToString(existingEvent.OrganizerID) != userID {
		router.RespondWithError(w, http.StatusForbidden, "Nu ai permisiunea sa modifici acest eveniment")
		return
	}
	var organizerUUID pgtype.UUID
	if err := organizerUUID.Scan(userID); err != nil || !organizerUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID organizator invalid")
		return
	}
	profile, err := h.Queries.GetOrganizerProfile(r.Context(), organizerUUID)
	if err != nil || !organizer.IsVerified(profile) {
		router.RespondWithError(w, http.StatusForbidden, "Firma organizatorului trebuie validata inainte de modificarea unui eveniment")
		return
	}
	hasPaidTickets := false
	for _, ticketType := range req.TicketTypes {
		if !validTicketFields(ticketType.Name, ticketType.Capacity) {
			router.RespondWithError(w, http.StatusBadRequest, "Numele sau capacitatea tipului de bilet este invalidă")
			return
		}
		if ticketType.PriceRon < 0 {
			router.RespondWithError(w, http.StatusBadRequest, "Pretul biletului nu poate fi negativ")
			return
		}
		hasPaidTickets = hasPaidTickets || ticketType.PriceRon > 0
	}
	if hasPaidTickets && !organizer.CanSellTickets(profile) {
		router.RespondWithError(w, http.StatusForbidden, "Configureaza Stripe inainte de a salva bilete cu plata")
		return
	}
	if req.BannerURL != nil && *req.BannerURL != "" {
		if _, ok := ownedEventBannerKey(*req.BannerURL, userID); !ok {
			router.RespondWithError(w, http.StatusBadRequest, "Bannerul trebuie incarcat din contul organizatorului curent")
			return
		}
	}
	if req.Vibe == "" {
		router.RespondWithError(w, http.StatusBadRequest, "Vibe is required")
		return
	}
	startTime, endTime, validInterval := common.ParseTimeInterval(req.StartTime, req.EndTime)
	if !validInterval {
		router.RespondWithError(w, http.StatusBadRequest, "Intervalul evenimentului este invalid")
		return
	}
	status, publishAt, err := publicationParams(req.Status, req.PublishAt, endTime)
	if err != nil {
		router.RespondWithError(w, http.StatusBadRequest, err.Error())
		return
	}

	tx, err := h.DB.Begin(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la pornirea tranzactiei")
		return
	}
	defer tx.Rollback(r.Context())

	qtx := h.Queries.WithTx(tx)
	if _, err := qtx.LockOwnedEventForBannerChange(r.Context(), db.LockOwnedEventForBannerChangeParams{
		ID: eventUUID, OrganizerID: organizerUUID,
	}); err != nil {
		router.RespondWithError(w, http.StatusConflict, "Evenimentul nu mai poate fi modificat")
		return
	}
	// The lock may have waited for a cancellation, publication or another edit.
	// Base every state-dependent check on the event read under that lock.
	currentEvent, err := qtx.GetEventForCheckout(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Evenimentul nu a putut fi verificat")
		return
	}
	if currentEvent.Status == "completed" || !currentEvent.EndTime.Time.After(time.Now()) {
		router.RespondWithError(w, http.StatusConflict, "Evenimentele incheiate nu mai pot fi modificate. Foloseste evenimentul ca template.")
		return
	}
	if currentEvent.Status == "cancel_pending" || currentEvent.Status == "refunding" || currentEvent.Status == "cancelled" {
		router.RespondWithError(w, http.StatusConflict, "Evenimentul nu poate fi modificat cat timp anularea sau refundurile sunt procesate")
		return
	}
	// Under the event lock, compare the last editor save, not operational
	// changes such as a ticket admission or offline snapshot. Legacy clients
	// omit the field. Explicit null expects an edition with no recorded edit.
	if req.ExpectedUpdatedAt != nil {
		var expected *time.Time
		if err := json.Unmarshal(req.ExpectedUpdatedAt, &expected); err != nil {
			router.RespondWithError(w, http.StatusBadRequest, "Data ultimei modificări este invalidă")
			return
		}
		var saved pgtype.Timestamptz
		if err := tx.QueryRow(r.Context(), "SELECT (SELECT saved_at FROM event_editor_saves WHERE event_id=$1)", eventUUID).Scan(&saved); err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Ultima modificare nu a putut fi verificată")
			return
		}
		if saved.Valid != (expected != nil) || (saved.Valid && !saved.Time.Equal(*expected)) {
			respondTicketConflict(w, "EVENT_CONFIGURATION_CHANGED", "Evenimentul s-a modificat. Redeschide ediția înainte de salvare.")
			return
		}
	}
	address, ok := choice.resolve(w, r.Context(), tx, eventLocation{&req.LocationName, &req.City, &req.GooglePlaceID, &req.Latitude, &req.Longitude, req.LocationAddress}, &currentEvent)
	if !ok {
		return
	}
	googlePlaceID := req.GooglePlaceID
	if externalURL.Valid && !currentEvent.ExternalTicketUrl.Valid {
		var hasSpottrTicketingArtifacts bool
		if err := tx.QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM ticket_types WHERE event_id = $1)
			    OR EXISTS (SELECT 1 FROM orders WHERE event_id = $1)
			    OR EXISTS (SELECT 1 FROM invitation_tickets WHERE event_id = $1)
			    OR EXISTS (SELECT 1 FROM promo_codes WHERE event_id = $1)`, eventUUID).Scan(&hasSpottrTicketingArtifacts); err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Istoricul de ticketing al evenimentului nu a putut fi verificat")
			return
		}
		if hasSpottrTicketingArtifacts {
			respondTicketConflict(w, "TICKET_EXTERNAL_LOCKED", "Un eveniment care are deja tipuri de bilete, comenzi, invitatii sau coduri promo Spottr nu poate fi mutat pe vanzare externa")
			return
		}
	}
	if req.Program == nil && len(currentEvent.Program) > 0 {
		if err := json.Unmarshal(currentEvent.Program, &req.Program); err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, errInvalidProgram.Error())
			return
		}
	} else if req.Program != nil && req.ExpectedUpdatedAt == nil {
		respondTicketConflict(w, "EVENT_CONFIGURATION_CHANGED", "Redeschide ediția înainte de a salva programul.")
		return
	}
	program, err := req.Program.encode(startTime, endTime)
	if err != nil {
		router.RespondWithError(w, http.StatusBadRequest, errInvalidProgram.Error())
		return
	}
	if (req.AccessStartsAt != nil || req.AccessEndsAt != nil) && req.ExpectedUpdatedAt == nil {
		respondTicketConflict(w, "EVENT_CONFIGURATION_CHANGED", "Redeschide ediția înainte de a salva programul de acces.")
		return
	}
	opens, closes, validAccess := admissionWindow(req.AccessStartsAt, req.AccessEndsAt, startTime, endTime, &currentEvent, req.Program)
	if !validAccess {
		router.RespondWithError(w, http.StatusBadRequest, "INVALID_ACCESS_WINDOW")
		return
	}
	if !prepareTicketEdit(w, r.Context(), tx, currentEvent, req) {
		return
	}
	currentBannerAsset, err := currentEventBannerAsset(r.Context(), qtx, eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul curent nu a putut fi verificat")
		return
	}
	requestedBannerURL := ""
	if req.BannerURL != nil {
		requestedBannerURL = *req.BannerURL
	}
	claimedBannerAsset, err := claimEventBannerAsset(r.Context(), qtx, organizerUUID, currentBannerAsset, requestedBannerURL)
	if errors.Is(err, errEventBannerAssetUnavailable) {
		router.RespondWithError(w, http.StatusBadRequest, "Bannerul nu mai este disponibil. Incarca-l din nou")
		return
	}
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul nu a putut fi rezervat")
		return
	}
	bannerURL := pgtype.Text{}
	if req.BannerURL != nil && *req.BannerURL != "" {
		bannerURL = pgtype.Text{String: *req.BannerURL, Valid: true}
	}

	// 4. Update Eveniment
	event, err := qtx.EditEvent(r.Context(), db.EditEventParams{
		LocationAddress:            address,
		AccessStartsAt:             opens,
		AccessEndsAt:               closes,
		Program:                    program,
		VatPercentage:              vat,
		ExternalTicketUrl:          externalURL,
		ID:                         eventUUID,
		Title:                      req.Title,
		Category:                   req.Category,
		StartTime:                  pgtype.Timestamptz{Time: startTime, Valid: true},
		EndTime:                    pgtype.Timestamptz{Time: endTime, Valid: true},
		LocationName:               req.LocationName,
		Latitude:                   req.Latitude,
		Longitude:                  req.Longitude,
		GooglePlaceID:              googlePlaceID,
		Description:                pgtype.Text{String: req.Description, Valid: true},
		Status:                     status,
		PublishAt:                  publishAt,
		MarkPublished:              status == "published",
		BannerUrl:                  bannerURL,
		City:                       req.City,
		Vibe:                       req.Vibe,
		OrganizerAbsorbsServiceFee: req.OrganizerAbsorbsServiceFee,
		// Adaugă restul câmpurilor din EditEventParams generat de sqlc
	})
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la salvarea evenimentului: "+err.Error())
		return
	}
	if !choice.save(w, r.Context(), tx, eventUUID) {
		return
	}
	if err := applyEventBannerReference(r.Context(), qtx, eventUUID, currentBannerAsset, claimedBannerAsset); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul evenimentului nu a putut fi actualizat")
		return
	}

	// 5. Procesare Bilete (Upsert: Update dacă are ID, Insert dacă nu are ID)
	for _, t := range req.TicketTypes {
		startSales, endSales, validSales := common.ParseTimeInterval(t.StartSales, t.EndSales)
		if !validSales {
			router.RespondWithError(w, http.StatusBadRequest, "Intervalul de vanzare a biletului este invalid")
			return
		}

		var ticketUUID pgtype.UUID
		if t.ID != nil && *t.ID != "" {
			if err := ticketUUID.Scan(*t.ID); err != nil || !ticketUUID.Valid {
				router.RespondWithError(w, http.StatusBadRequest, "ID-ul tipului de bilet este invalid")
				return
			}
		}

		sessions, err := req.Program.access(t.SessionIDs)
		if err != nil {
			router.RespondWithError(w, http.StatusBadRequest, err.Error())
			return
		}
		if ticketUUID.Valid {
			var rowsAffected int64
			rowsAffected, err = qtx.UpdateTicketTypeForEvent(r.Context(), db.UpdateTicketTypeForEventParams{
				SessionIds:  sessions,
				ID:          ticketUUID,
				Name:        t.Name,
				PriceRon:    t.PriceRon,
				Capacity:    t.Capacity,
				Description: pgtype.Text{String: t.Description, Valid: true},
				StartSales:  pgtype.Timestamptz{Time: startSales, Valid: true},
				EndSales:    pgtype.Timestamptz{Time: endSales, Valid: true},
				EventID:     eventUUID,
			})
			if err == nil && rowsAffected != 1 {
				router.RespondWithError(w, http.StatusBadRequest, "Tipul de bilet nu apartine acestui eveniment")
				return
			}
		} else {
			ticketUUID, err = qtx.CreateTicketType(r.Context(), db.CreateTicketTypeParams{
				SessionIds:  sessions,
				EventID:     eventUUID,
				Name:        t.Name,
				PriceRon:    t.PriceRon,
				Capacity:    t.Capacity,
				Description: pgtype.Text{String: t.Description, Valid: true},
				StartSales:  pgtype.Timestamptz{Time: startSales, Valid: true},
				EndSales:    pgtype.Timestamptz{Time: endSales, Valid: true},
			})
		}

		if err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Eroare la salvarea biletului: "+err.Error())
			return
		}
		if err := offers.Save(r.Context(), tx, h.Abuse, eventUUID, ticketUUID, t.Input); err != nil {
			router.RespondWithError(w, http.StatusBadRequest, offers.ErrInvalid.Error())
			return
		}
	}

	if req.Lineup != nil {
		if err := saveEventLineup(r.Context(), qtx, eventUUID, organizerUUID, *req.Lineup, true); err != nil {
			router.RespondWithError(w, http.StatusBadRequest, "Lineup-ul nu a putut fi salvat: "+err.Error())
			return
		}
	}

	// Return the exact edited snapshot, including IDs assigned to new types.
	updated, err := qtx.GetEventWithStats(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Evenimentul editat nu a putut fi reîncărcat")
		return
	}
	// Omitted types survive a partial edit. Do not leave them pointing to a
	// removed session, or convert an existing unrestricted right by omission.
	response := MapFromDBGetEventWithStats(updated)
	if req.Program != nil {
		for _, ticket := range response.TicketTypes {
			if _, err := req.Program.access(ticket.SessionIDs); err != nil {
				respondTicketConflict(w, "TICKET_ACCESS_LOCKED", "Verifică sesiunile tipurilor de bilete existente.")
				return
			}
		}
	}
	// Older editors may omit existing tiers. Check the final inventory in
	// the transaction before publishing or scheduling paid tickets.
	if status != "draft" && !externalURL.Valid && !organizer.CanSellTickets(profile) {
		var paid bool
		if err := tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM ticket_types WHERE event_id=$1 AND price_ron>0)", eventUUID).Scan(&paid); err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Stocul biletelor nu a putut fi verificat")
			return
		}
		if paid {
			router.RespondWithError(w, http.StatusForbidden, "Configureaza Stripe inainte de a publica bilete cu plata")
			return
		}
	}
	// 6. Commit Tranzacție
	if err := tx.Commit(r.Context()); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la finalizarea tranzactiei")
		return
	}
	h.editorVersion.Add(1)
	if currentEvent.Status != "published" && event.Status == "published" {
		if err := h.Queries.CreateOrganizerEventNotifications(r.Context(), event.ID); err != nil {
			log.Printf("organizer event notification failed for event %s: %v", idStr, err)
		}
	}

	h.respondEdition(w, r, 200, response, true)
}

// HandleDeleteEvent - Ștergere eveniment
func (h *Handler) HandleDeleteEvent(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	var eventUUID pgtype.UUID
	if err := eventUUID.Scan(idStr); err != nil || !eventUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID invalid")
		return
	}

	userID, err := auth.GetUserIDFromContext(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	existingEvent, err := h.Queries.GetEventWithStats(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusNotFound, "Evenimentul nu a fost gasit")
		return
	}
	if common.UUIDToString(existingEvent.OrganizerID) != userID {
		router.RespondWithError(w, http.StatusForbidden, "Nu ai permisiunea sa stergi acest eveniment")
		return
	}

	tx, err := h.DB.Begin(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la pornirea tranzactiei")
		return
	}
	defer tx.Rollback(r.Context())

	qtx := h.Queries.WithTx(tx)
	var organizerUUID pgtype.UUID
	if err := organizerUUID.Scan(userID); err != nil || !organizerUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID organizator invalid")
		return
	}
	if _, err := qtx.LockOwnedEventForBannerChange(r.Context(), db.LockOwnedEventForBannerChangeParams{
		ID: eventUUID, OrganizerID: organizerUUID,
	}); err != nil {
		router.RespondWithError(w, http.StatusConflict, "Evenimentul nu mai poate fi sters")
		return
	}
	currentBannerAsset, err := currentEventBannerAsset(r.Context(), qtx, eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul curent nu a putut fi verificat")
		return
	}
	if _, err := claimEventBannerAsset(r.Context(), qtx, organizerUUID, currentBannerAsset, ""); err != nil {
		router.RespondWithError(w, http.StatusConflict, "Bannerul evenimentului este procesat. Incearca din nou")
		return
	}
	completedOrders, err := qtx.CountCompletedOrdersForEvent(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Vanzarile evenimentului nu au putut fi verificate")
		return
	}
	if completedOrders > 0 {
		router.RespondWithError(w, http.StatusConflict, "Evenimentele cu bilete vandute nu pot fi sterse")
		return
	}

	orders, err := qtx.CountEventOrders(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Comenzile evenimentului nu au putut fi verificate")
		return
	}
	if orders > 0 {
		router.RespondWithError(w, http.StatusConflict, "Evenimentul are comenzi de bilete si nu poate fi sters")
		return
	}

	// An event can have a paid promotion without having sold any tickets.
	// Keep campaigns whose Stripe checkout or payment still needs a record.
	var hasPromotionPayments bool
	if err := tx.QueryRow(r.Context(), `
		SELECT EXISTS (
			SELECT 1 FROM promotion_campaigns campaign
			WHERE campaign.event_id = $1
			  AND (campaign.status IN ('pending_payment', 'active', 'scheduled')
			       OR campaign.paid_at IS NOT NULL OR campaign.stripe_payment_intent_id IS NOT NULL
			       OR EXISTS (SELECT 1 FROM promotion_checkout_reviews review
			                  WHERE review.campaign_id = campaign.id AND review.status = 'needs_review'))
		)`, eventUUID).Scan(&hasPromotionPayments); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Promovarile evenimentului nu au putut fi verificate")
		return
	}
	if hasPromotionPayments {
		router.RespondWithError(w, http.StatusConflict, "Evenimentul are promovari platite sau in curs si nu poate fi sters. Foloseste cererea de anulare.")
		return
	}

	// Cloakroom commands take the same event lock, so no allocation can race
	// this check. Keep every custody record, including cancelled/returned ones,
	// but allow deletion of an unused event that only has cloakroom setup.
	var wardrobeHistory bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM wardrobe_deposits WHERE event_id=$1)`, eventUUID).Scan(&wardrobeHistory); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Istoricul garderobei nu a putut fi verificat")
		return
	}
	if wardrobeHistory {
		router.RespondWithError(w, http.StatusConflict, "Evenimentul are depozitari sau istoric de garderoba si nu poate fi sters")
		return
	}
	for _, statement := range []string{
		`DELETE FROM wardrobe_audit WHERE event_id=$1`,
		`DELETE FROM wardrobe_staff WHERE event_id=$1`,
		`DELETE FROM wardrobe_zones WHERE event_id=$1`, // slots cascade with their zone
	} {
		if _, err := tx.Exec(r.Context(), statement, eventUUID); err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Configurarea garderobei nu a putut fi eliminata")
			return
		}
	}

	if existingEvent.Status == "published" {
		if err := qtx.SetEventStatus(r.Context(), db.SetEventStatusParams{ID: eventUUID, Status: "draft"}); err != nil {
			router.RespondWithError(w, http.StatusInternalServerError, "Evenimentul nu a putut fi mutat in draft inainte de stergere")
			return
		}
	}

	if err := qtx.DeleteEvent(r.Context(), eventUUID); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la ștergerea evenimentului")
		return
	}
	if err := applyEventBannerReference(r.Context(), qtx, eventUUID, currentBannerAsset, pgtype.UUID{}); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Bannerul evenimentului nu a putut fi programat pentru stergere")
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la finalizarea stergerii evenimentului")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// HandleGetLiveEventsInArea - Căutare pe hartă
func (h *Handler) HandleGetLiveEventsInArea(w http.ResponseWriter, r *http.Request) {
	latMin, _ := strconv.ParseFloat(r.URL.Query().Get("latMin"), 64)
	latMax, _ := strconv.ParseFloat(r.URL.Query().Get("latMax"), 64)
	lonMin, _ := strconv.ParseFloat(r.URL.Query().Get("lonMin"), 64)
	lonMax, _ := strconv.ParseFloat(r.URL.Query().Get("lonMax"), 64)

	events, err := h.Queries.GetLiveEventsInArea(r.Context(), db.GetLiveEventsInAreaParams{
		Latitude:    latMin,
		Latitude_2:  latMax,
		Longitude:   lonMin,
		Longitude_2: lonMax,
	})
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la preluarea hărții")
		return
	}

	result := make([]db.GetLiveEventsInAreaRow, 0, len(events))
	for _, e := range events {
		result = append(result, e)
	}
	router.RespondWithJSON(w, http.StatusOK, result)
}

func validateGooglePlaceID(ctx context.Context, placeID, apiKey string) error {
	url := fmt.Sprintf("https://maps.googleapis.com/maps/api/place/details/json?place_id=%s&fields=place_id&key=%s", placeID, apiKey)
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	var result struct {
		Status string `json:"status"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&result)
	if result.Status != "OK" {
		return fmt.Errorf("place ID invalid")
	}
	return nil
}

// HandleListEvents preia evenimentele publice (suportă filtrare categorie, live sau geolocație pentru hartă)
func (h *Handler) HandleListEvents(w http.ResponseWriter, r *http.Request) {
	homeCity, ok := router.HomeCity(w, r)
	if !ok {
		return
	}
	category := r.URL.Query().Get("category")
	city := r.URL.Query().Get("city")
	vibe := r.URL.Query().Get("vibe")
	searchPattern, searchErr := eventSearchPattern(r.URL.Query().Get("q"))
	if searchErr != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Cautarea poate avea cel mult 120 de caractere")
		return
	}
	startsAfter, startsAfterErr := parseOptionalEventTime(r.URL.Query().Get("startsAfter"))
	startsBefore, startsBeforeErr := parseOptionalEventTime(r.URL.Query().Get("startsBefore"))
	if startsAfterErr != nil || startsBeforeErr != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Intervalul de timp este invalid")
		return
	}
	var nightDate pgtype.Date
	if night := r.URL.Query().Get("nightDate"); night != "" {
		start, _, err := common.NightBounds(night)
		if err != nil {
			router.RespondWithError(w, http.StatusBadRequest, "INVALID_NIGHT_DATE")
			return
		}
		if startsAfter.Valid || startsBefore.Valid {
			router.RespondWithError(w, http.StatusBadRequest, "AMBIGUOUS_NIGHT_INTERVAL")
			return
		}
		nightDate = pgtype.Date{Time: start, Valid: true}
	}
	pageStr := r.URL.Query().Get("page")
	organizerID := pgtype.UUID{}
	if organizerIDValue := r.URL.Query().Get("organizerId"); organizerIDValue != "" {
		if err := organizerID.Scan(organizerIDValue); err != nil || !organizerID.Valid {
			router.RespondWithError(w, http.StatusBadRequest, "ID organizator invalid")
			return
		}
	}

	// Preluare parametri hartă (dacă există)
	latMinStr := r.URL.Query().Get("latMin")
	latMaxStr := r.URL.Query().Get("latMax")
	lonMinStr := r.URL.Query().Get("lonMin")
	lonMaxStr := r.URL.Query().Get("lonMax")

	// Paginare implicită
	pageSize := int32(20)
	if organizerID.Valid {
		pageSize = 100
	}
	offset, pageErr := eventPageOffset(pageStr, pageSize)
	if pageErr != nil {
		router.RespondWithError(w, http.StatusBadRequest, "Pagina invalida")
		return
	}

	params := db.ListEventsParams{
		Category:           category,
		City:               city,
		HomeCity:           homeCity,
		Vibe:               vibe,
		SearchPattern:      searchPattern,
		StartsAfter:        startsAfter,
		StartsBefore:       startsBefore,
		NightDate:          nightDate,
		IncludeUnconfirmed: nightDate.Valid && r.URL.Query().Get("includeUnconfirmed") == "true",
		ReqLimit:           pageSize,
		ReqOffset:          offset,
		OrganizerID:        organizerID,
	}

	// Setăm valoarea pentru starea Check-In a utilizatorului curent
	var pgUserID pgtype.UUID
	if userIDStr, err := auth.GetUserIDFromContext(r.Context()); err == nil && userIDStr != "" {
		_ = pgUserID.Scan(userIDStr)
	}
	params.UserID = pgUserID

	// Filtru opțional Geolocație (Hartă)
	if latMin, err := strconv.ParseFloat(latMinStr, 64); err == nil {
		latMax, _ := strconv.ParseFloat(latMaxStr, 64)
		lonMin, _ := strconv.ParseFloat(lonMinStr, 64)
		lonMax, _ := strconv.ParseFloat(lonMaxStr, 64)

		params.LatMin = pgtype.Float8{Float64: latMin, Valid: true}
		params.LatMax = pgtype.Float8{Float64: latMax, Valid: true}
		params.LonMin = pgtype.Float8{Float64: lonMin, Valid: true}
		params.LonMax = pgtype.Float8{Float64: lonMax, Valid: true}
	}

	// Include ALL query arguments, especially viewer identity and map bounds.
	// Personalized fields must never be shared between accounts.
	cacheKey, _ := json.Marshal([]any{h.editorVersion.Load(), params})
	listCache := h.lists
	if nightDate.Valid || params.LatMin.Valid || searchPattern != "" || homeCity != "" || city != "" || strings.Contains(r.Header.Get("Cache-Control"), "no-cache") {
		listCache = nil
	}
	dbEvents, err := listCache.Get(r.Context(), string(cacheKey), func(ctx context.Context) ([]db.ListEventsRow, error) {
		return h.Queries.ListEvents(ctx, params)
	})
	if err != nil {
		log.Printf("ListEvents query failed: %v", err)
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la listare")
		return
	}

	result := make([]EventResponse, 0, len(dbEvents))
	for _, row := range dbEvents {
		row.IsLive = pgtype.Bool{Bool: row.Status == "published" && eventLive(row.Program, row.StartTime.Time, row.EndTime.Time, time.Now()), Valid: true}
		event := MapFromDBListEvents(row)
		event.CheckProgram = params.IncludeUnconfirmed && len(row.Program) == 0 && row.StartTime.Time.Before(nightDate.Time)
		result = append(result, event)
	}
	if nightDate.Valid {
		w.Header().Set("Cache-Control", "private, no-store")
	}
	if homeCity != "" {
		w.Header().Set(router.HomeCityHeader, homeCity)
		w.Header().Set("Cache-Control", "private, no-store")
	}
	if !h.hydrate(w, r, result, false) {
		return
	}
	router.RespondWithJSON(w, http.StatusOK, result)
}

func parseOptionalEventTime(value string) (pgtype.Timestamptz, error) {
	if value == "" {
		return pgtype.Timestamptz{}, nil
	}

	parsed, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return pgtype.Timestamptz{}, err
	}
	return pgtype.Timestamptz{Time: parsed, Valid: true}, nil
}

func (h *Handler) HandleGetEventByID(w http.ResponseWriter, r *http.Request) {
	idStr := chi.URLParam(r, "id")
	var eventUUID pgtype.UUID
	if err := eventUUID.Scan(idStr); err != nil || !eventUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID-ul evenimentului este invalid")
		return
	}

	// Preluăm ID-ul utilizatorului din context dacă este autentificat (pentru user_has_checked_in)
	var pgUserID pgtype.UUID
	if userIDStr, err := auth.GetUserIDFromContext(r.Context()); err == nil && userIDStr != "" {
		_ = pgUserID.Scan(userIDStr)
	}

	// Executăm query-ul unificat
	params := db.GetEventByIDParams{
		UserID: pgUserID,
		ID:     eventUUID,
	}
	cacheKey, _ := json.Marshal([]any{h.editorVersion.Load(), params})
	detailCache := h.details
	if h.DB != nil || strings.Contains(r.Header.Get("Cache-Control"), "no-cache") {
		detailCache = nil
	}
	dbRow, err := detailCache.Get(r.Context(), string(cacheKey), func(ctx context.Context) (db.GetEventByIDRow, error) {
		return h.Queries.GetEventByID(ctx, params)
	})
	if err != nil {
		router.RespondWithError(w, http.StatusNotFound, "Evenimentul nu a fost găsit")
		return
	}

	dbRow.IsLive = pgtype.Bool{Bool: dbRow.Status == "published" && eventLive(dbRow.Program, dbRow.StartTime.Time, dbRow.EndTime.Time, time.Now()), Valid: true}

	// Event content is cached briefly, but checkout pricing must reflect the latest
	// admin settings, including immediately after a stale quote was rejected.
	commission, err := h.Queries.GetEffectiveCommission(r.Context(), dbRow.OrganizerID)
	if err != nil {
		router.RespondWithError(w, http.StatusServiceUnavailable, "COMMISSION_UNAVAILABLE")
		return
	}
	dbRow.CommissionPerOrderBani = commission.PerOrderBani
	dbRow.CommissionRateBps = commission.RateBps
	dbRow.CommissionPerTicketBani = commission.PerTicketBani

	// Returnăm structura curată, cu bilete incluse și fără date financiare secrete
	response := MapFromDBGetEvent(dbRow)
	if h.DB != nil {
		var gifts bool
		if err := h.DB.QueryRow(r.Context(), `SELECT e.status='published' AND NOT e.ticket_transfers_locked AND e.external_ticket_url IS NULL
			AND EXISTS (SELECT FROM ticket_types tt WHERE tt.event_id=e.id AND tt.access_policy IS NULL AND tt.tickets_sold<tt.capacity
				AND ticket_transfer_deadline(e.id,tt.id)>CURRENT_TIMESTAMP)
			FROM events e WHERE e.id=$1`, eventUUID).Scan(&gifts); err != nil {
			router.RespondWithError(w, 503, "EVENT_ACCESS_UNAVAILABLE")
			return
		}
		response.GiftPurchasesAvailable = &gifts
	}
	h.respondEdition(w, r, 200, response, false)
}

// HandleListEventsWithStats se ocupă strict de Dashboard-ul organizatorului
func (h *Handler) HandleListEventsWithStats(w http.ResponseWriter, r *http.Request) {
	userIDStr, err := auth.GetUserIDFromContext(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}
	var organizerUUID pgtype.UUID
	_ = organizerUUID.Scan(userIDStr)

	dbRows, err := h.Queries.ListEventsWithStats(r.Context(), organizerUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Eroare la procesarea datelor de dashboard")
		return
	}

	result := make([]EventResponse, 0, len(dbRows))
	for _, row := range dbRows {
		row.IsLive = pgtype.Bool{Bool: eventLive(row.Program, row.StartTime.Time, row.EndTime.Time, time.Now()), Valid: true}
		result = append(result, MapFromDBListEventsWithStats(row))
	}
	if !h.hydrate(w, r, result, true) {
		return
	}
	router.RespondWithJSON(w, http.StatusOK, result)
}

func (h *Handler) HandleGetEventWithStats(w http.ResponseWriter, r *http.Request) {
	// 1. Preluăm și validăm ID-ul utilizatorului logat (trebuie să fie organizatorul)
	userIDStr, err := auth.GetUserIDFromContext(r.Context())
	if err != nil {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}

	// 2. Preluăm ID-ul evenimentului din URL
	idStr := chi.URLParam(r, "id")
	var eventUUID pgtype.UUID
	if err := eventUUID.Scan(idStr); err != nil || !eventUUID.Valid {
		router.RespondWithError(w, http.StatusBadRequest, "ID-ul evenimentului este invalid")
		return
	}

	// 3. Executăm query-ul complet cu statistici
	dbRow, err := h.Queries.GetEventWithStats(r.Context(), eventUUID)
	if err != nil {
		router.RespondWithError(w, http.StatusNotFound, "Evenimentul nu a fost găsit")
		return
	}

	// 4. Protecție: Verificăm dacă cel care cere statisticile este chiar organizatorul acestui eveniment
	if common.UUIDToString(dbRow.OrganizerID) != userIDStr {
		router.RespondWithError(w, http.StatusForbidden, "Nu aveți permisiunea de a vedea statisticile acestui eveniment")
		return
	}

	dbRow.IsLive = pgtype.Bool{Bool: eventLive(dbRow.Program, dbRow.StartTime.Time, dbRow.EndTime.Time, time.Now()), Valid: true}

	// 5. Trimitem răspunsul complet (cu vânzări și încasări incluse)
	h.respondEdition(w, r, 200, MapFromDBGetEventWithStats(dbRow), true)
}

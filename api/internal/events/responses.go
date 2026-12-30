package events

import (
	"encoding/json"
	"time"

	db "pulse-api/db/generated"
	"pulse-api/internal/common"
	"pulse-api/internal/offers"
)

type TicketTypeResponse struct {
	offers.Terms
	GroupCount  int32     `json:"groupCount,omitempty"`
	SessionIDs  []string  `json:"sessionIds,omitempty"`
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	PriceRon    int32     `json:"priceRon"`
	Capacity    int32     `json:"capacity"`
	StartSales  time.Time `json:"startSales"`
	EndSales    time.Time `json:"endSales"`
	Description string    `json:"description,omitempty"`
	TicketsSold *int32    `json:"ticketsSold,omitempty"`
}

type ArtistResponse struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	ImageURL        string `json:"imageUrl"`
	Stage           string `json:"stage,omitempty"`
	PerformanceTime string `json:"performanceTime,omitempty"`
	SpotifyURL      string `json:"spotifyUrl,omitempty"`
	IsHeadliner     bool   `json:"isHeadliner"`
	Source          string `json:"source"`
}

type EventStatsResponse struct {
	TotalCheckIns       int64  `json:"totalCheckIns"`
	UserHasCheckedIn    *bool  `json:"userHasCheckedIn,omitempty"`
	IsFavorited         *bool  `json:"isFavorited,omitempty"`
	TotalTicketsSold    *int64 `json:"totalTicketsSold,omitempty"`
	TotalTicketsScanned *int64 `json:"totalTicketsScanned,omitempty"`
	TotalRevenueRon     *int64 `json:"totalRevenueRon,omitempty"`
	InterestedCount     *int64 `json:"interestedCount,omitempty"`
	GoingCount          *int64 `json:"goingCount,omitempty"`
	TicketHolderCount   *int64 `json:"ticketHolderCount,omitempty"`
}

type EventResponse struct {
	venueFields
	HasLockedTickets           bool                 `json:"hasLockedTickets,omitempty"`
	AccessStartsAt             *time.Time           `json:"accessStartsAt,omitempty"`
	AccessEndsAt               *time.Time           `json:"accessEndsAt,omitempty"`
	PreparedPackCount          *int64               `json:"preparedPackCount,omitempty"`
	Program                    json.RawMessage      `json:"program,omitempty"`
	CheckProgram               bool                 `json:"checkProgram,omitempty"`
	GiftPurchasesAvailable     *bool                `json:"giftPurchasesAvailable,omitempty"`
	CommissionRateBps          int32                `json:"commissionRateBps"`
	CommissionPerTicketBani    int32                `json:"commissionPerTicketBani"`
	CommissionPerOrderBani     any                  `json:"commissionPerOrderBani,omitempty"`
	VATPercentage              *float64             `json:"vatPercentage,omitempty"`
	ID                         string               `json:"id"`
	OrganizerID                string               `json:"organizerId"`
	Title                      string               `json:"title"`
	Description                string               `json:"description,omitempty"`
	Category                   string               `json:"category"`
	Status                     string               `json:"status"`
	BannerUrl                  string               `json:"bannerUrl,omitempty"`
	GooglePlaceID              string               `json:"googlePlaceId"`
	LocationName               string               `json:"locationName"`
	City                       string               `json:"city"`
	Vibe                       string               `json:"vibe"`
	OrganizerAbsorbsServiceFee bool                 `json:"organizerAbsorbsServiceFee"`
	ExternalTicketURL          string               `json:"externalTicketUrl,omitempty"`
	Latitude                   float64              `json:"latitude"`
	Longitude                  float64              `json:"longitude"`
	StartTime                  time.Time            `json:"startTime"`
	EndTime                    time.Time            `json:"endTime"`
	PublishAt                  *time.Time           `json:"publishAt,omitempty"`
	IsLive                     bool                 `json:"isLive"`
	CreatedAt                  time.Time            `json:"createdAt"`
	UpdatedAt                  *time.Time           `json:"updatedAt,omitempty"`
	TicketTypes                []TicketTypeResponse `json:"ticketTypes"`
	TicketTypesRevision        string               `json:"ticketTypesRevision,omitempty"`
	Lineup                     []ArtistResponse     `json:"lineup"`
	Stats                      EventStatsResponse   `json:"stats"`
}

// Funcție ajutătoare universală cu logging detaliat pentru parsarea biletelor
func parseTicketTypesWithLogs(functionName string, rawField interface{}) []TicketTypeResponse {
	tickets := []TicketTypeResponse{}

	if rawField == nil {
		return tickets
	}

	intermedBytes, err := json.Marshal(rawField)
	if err != nil {
		return tickets
	}

	// Structură temporară locală pentru a prinde cheile din DB/JSON
	type dbTicketTypeAlias struct {
		GroupOffer   *offers.Group  `json:"group_offer"`
		AccessPolicy *offers.Limits `json:"access_policy"`
		GroupCount   int32          `json:"group_count"`
		SessionIDs   []string       `json:"session_ids"`
		ID           string         `json:"id"`
		Name         string         `json:"name"`
		PriceRon     int32          `json:"price_ron"`
		Capacity     int32          `json:"capacity"`
		StartSales   time.Time      `json:"start_sales"`
		EndSales     time.Time      `json:"end_sales"`
		Description  string         `json:"description"`
		TicketsSold  *int32         `json:"tickets_sold"`
	}

	var dbTickets []dbTicketTypeAlias
	if err := json.Unmarshal(intermedBytes, &dbTickets); err != nil {
		return tickets
	}

	// Mapezi în structura ta existentă `TicketTypeResponse`
	for _, t := range dbTickets {
		tickets = append(tickets, TicketTypeResponse{
			Terms:       offers.Terms{GroupOffer: t.GroupOffer, AccessPolicy: t.AccessPolicy},
			GroupCount:  t.GroupCount,
			SessionIDs:  t.SessionIDs,
			ID:          t.ID,
			Name:        t.Name,
			PriceRon:    t.PriceRon,
			Capacity:    t.Capacity,
			StartSales:  t.StartSales,
			EndSales:    t.EndSales,
			Description: t.Description,
			TicketsSold: t.TicketsSold,
		})
	}

	return tickets
}

func parseLineup(rawField interface{}) []ArtistResponse {
	lineup := []ArtistResponse{}
	if rawField == nil {
		return lineup
	}

	encoded, err := json.Marshal(rawField)
	if err != nil {
		return lineup
	}

	type dbArtist struct {
		ID              string  `json:"id"`
		Name            string  `json:"name"`
		ImageURL        string  `json:"image_url"`
		Stage           *string `json:"stage"`
		PerformanceTime *string `json:"performance_time"`
		SpotifyURL      *string `json:"spotify_url"`
		IsHeadliner     bool    `json:"is_headliner"`
		Source          string  `json:"source"`
	}

	var artists []dbArtist
	if err := json.Unmarshal(encoded, &artists); err != nil {
		return lineup
	}

	for _, artist := range artists {
		item := ArtistResponse{
			ID:          artist.ID,
			Name:        artist.Name,
			ImageURL:    artist.ImageURL,
			IsHeadliner: artist.IsHeadliner,
			Source:      artist.Source,
		}
		if artist.Stage != nil {
			item.Stage = *artist.Stage
		}
		if artist.PerformanceTime != nil {
			item.PerformanceTime = *artist.PerformanceTime
		}
		if artist.SpotifyURL != nil {
			item.SpotifyURL = *artist.SpotifyURL
		}
		lineup = append(lineup, item)
	}

	return lineup
}

// Mapare din ListEventsRow (Varianta Publică generală)
func MapFromDBListEvents(row db.ListEventsRow) EventResponse {
	tickets := parseTicketTypesWithLogs("MapFromDBListEvents", row.TicketTypes)
	lineup := parseLineup(row.Lineup)
	hasCheckedIn := row.UserHasCheckedIn
	isFavorited := row.IsFavorited

	return EventResponse{
		HasLockedTickets:           row.HasLockedTickets,
		Program:                    row.Program,
		AccessStartsAt:             accessTime(row.AccessStartsAt),
		AccessEndsAt:               accessTime(row.AccessEndsAt),
		ID:                         common.UUIDToString(row.ID),
		OrganizerID:                common.UUIDToString(row.OrganizerID),
		Title:                      row.Title,
		Description:                row.Description.String,
		Category:                   row.Category,
		Status:                     row.Status,
		BannerUrl:                  row.BannerUrl.String,
		GooglePlaceID:              row.GooglePlaceID,
		LocationName:               row.LocationName,
		City:                       row.City,
		Vibe:                       row.Vibe,
		OrganizerAbsorbsServiceFee: row.OrganizerAbsorbsServiceFee,
		CommissionRateBps:          row.CommissionRateBps,
		CommissionPerTicketBani:    row.CommissionPerTicketBani,
		CommissionPerOrderBani:     row.CommissionPerOrderBani,
		ExternalTicketURL:          row.ExternalTicketUrl.String,
		VATPercentage:              vatResponse(row.VatPercentage),
		Latitude:                   row.Latitude,
		Longitude:                  row.Longitude,
		StartTime:                  row.StartTime.Time,
		EndTime:                    row.EndTime.Time,
		IsLive:                     common.PgBoolToBool(row.IsLive),
		CreatedAt:                  row.CreatedAt.Time,
		TicketTypes:                tickets,
		Lineup:                     lineup,
		Stats: EventStatsResponse{
			TotalCheckIns:    row.TotalCheckIns,
			UserHasCheckedIn: &hasCheckedIn,
			IsFavorited:      &isFavorited,
			TotalTicketsSold: nil,
			TotalRevenueRon:  nil,
		},
	}
}

// Mapare din ListEventsWithStatsRow (Varianta de Management/Dashboard)
func MapFromDBListEventsWithStats(row db.ListEventsWithStatsRow) EventResponse {
	tickets := parseTicketTypesWithLogs("MapFromDBListEventsWithStats", row.TicketTypes)
	lineup := parseLineup(row.Lineup)
	ticketsSold := row.TotalTicketsSold
	ticketsScanned := row.TotalTicketsScanned
	revenue := row.TotalRevenueRon
	interested := row.InterestedCount
	going := int64(row.GoingCount)
	ticketHolders := row.TicketHolderCount
	var publishAt *time.Time
	if row.PublishAt.Valid {
		publishAt = &row.PublishAt.Time
	}
	var updatedAt *time.Time
	if row.EditorSavedAt.Valid {
		updatedAt = &row.EditorSavedAt.Time
	}

	return EventResponse{
		Program:                    row.Program,
		AccessStartsAt:             accessTime(row.AccessStartsAt),
		AccessEndsAt:               accessTime(row.AccessEndsAt),
		PreparedPackCount:          &row.PreparedPackCount,
		ID:                         common.UUIDToString(row.ID),
		OrganizerID:                common.UUIDToString(row.OrganizerID),
		Title:                      row.Title,
		Description:                row.Description.String,
		Category:                   row.Category,
		Status:                     row.Status,
		BannerUrl:                  row.BannerUrl.String,
		GooglePlaceID:              row.GooglePlaceID,
		LocationName:               row.LocationName,
		City:                       row.City,
		Vibe:                       row.Vibe,
		OrganizerAbsorbsServiceFee: row.OrganizerAbsorbsServiceFee,
		CommissionRateBps:          row.CommissionRateBps,
		CommissionPerTicketBani:    row.CommissionPerTicketBani,
		CommissionPerOrderBani:     row.CommissionPerOrderBani,
		ExternalTicketURL:          row.ExternalTicketUrl.String,
		VATPercentage:              vatResponse(row.VatPercentage),
		Latitude:                   row.Latitude,
		Longitude:                  row.Longitude,
		StartTime:                  row.StartTime.Time,
		EndTime:                    row.EndTime.Time,
		PublishAt:                  publishAt,
		IsLive:                     common.PgBoolToBool(row.IsLive),
		CreatedAt:                  row.CreatedAt.Time,
		UpdatedAt:                  updatedAt,
		TicketTypes:                tickets,
		TicketTypesRevision:        ticketTypesRevision(tickets, row.ExternalTicketUrl.String, row.OrganizerAbsorbsServiceFee, vatResponse(row.VatPercentage)),
		Lineup:                     lineup,
		Stats: EventStatsResponse{
			TotalCheckIns:       row.TotalCheckIns,
			UserHasCheckedIn:    nil,
			IsFavorited:         nil,
			TotalTicketsSold:    &ticketsSold,
			TotalTicketsScanned: &ticketsScanned,
			TotalRevenueRon:     &revenue,
			InterestedCount:     &interested,
			GoingCount:          &going,
			TicketHolderCount:   &ticketHolders,
		},
	}
}

// Mapare din GetEventByIDRow (Detalii Publice)
func MapFromDBGetEvent(row db.GetEventByIDRow) EventResponse {
	tickets := parseTicketTypesWithLogs("MapFromDBGetEvent", row.TicketTypes)
	lineup := parseLineup(row.Lineup)
	hasCheckedIn := row.UserHasCheckedIn
	isFavorited := row.IsFavorited

	return EventResponse{
		HasLockedTickets:           row.HasLockedTickets,
		Program:                    row.Program,
		AccessStartsAt:             accessTime(row.AccessStartsAt),
		AccessEndsAt:               accessTime(row.AccessEndsAt),
		ID:                         common.UUIDToString(row.ID),
		OrganizerID:                common.UUIDToString(row.OrganizerID),
		Title:                      row.Title,
		Description:                row.Description.String,
		Category:                   row.Category,
		Status:                     row.Status,
		BannerUrl:                  row.BannerUrl.String,
		GooglePlaceID:              row.GooglePlaceID,
		LocationName:               row.LocationName,
		City:                       row.City,
		Vibe:                       row.Vibe,
		OrganizerAbsorbsServiceFee: row.OrganizerAbsorbsServiceFee,
		CommissionRateBps:          row.CommissionRateBps,
		CommissionPerTicketBani:    row.CommissionPerTicketBani,
		CommissionPerOrderBani:     row.CommissionPerOrderBani,
		ExternalTicketURL:          row.ExternalTicketUrl.String,
		VATPercentage:              vatResponse(row.VatPercentage),
		Latitude:                   row.Latitude,
		Longitude:                  row.Longitude,
		StartTime:                  row.StartTime.Time,
		EndTime:                    row.EndTime.Time,
		IsLive:                     common.PgBoolToBool(row.IsLive),
		CreatedAt:                  row.CreatedAt.Time,
		TicketTypes:                tickets,
		Lineup:                     lineup,
		Stats: EventStatsResponse{
			TotalCheckIns:    row.TotalCheckIns,
			UserHasCheckedIn: &hasCheckedIn,
			IsFavorited:      &isFavorited,
			TotalTicketsSold: nil,
			TotalRevenueRon:  nil,
		},
	}
}

// Mapare din GetEventWithStatsRow (Detalii Admin/Organizator)
func MapFromDBGetEventWithStats(row db.GetEventWithStatsRow) EventResponse {
	tickets := parseTicketTypesWithLogs("MapFromDBGetEventWithStats", row.TicketTypes)
	lineup := parseLineup(row.Lineup)
	ticketsSold := row.TotalTicketsSold
	ticketsScanned := row.TotalTicketsScanned
	revenue := row.TotalRevenueRon
	interested := row.InterestedCount
	going := int64(row.GoingCount)
	ticketHolders := row.TicketHolderCount
	var publishAt *time.Time
	if row.PublishAt.Valid {
		publishAt = &row.PublishAt.Time
	}
	var updatedAt *time.Time
	if row.EditorSavedAt.Valid {
		updatedAt = &row.EditorSavedAt.Time
	}

	return EventResponse{
		Program:                    row.Program,
		AccessStartsAt:             accessTime(row.AccessStartsAt),
		AccessEndsAt:               accessTime(row.AccessEndsAt),
		PreparedPackCount:          &row.PreparedPackCount,
		ID:                         common.UUIDToString(row.ID),
		OrganizerID:                common.UUIDToString(row.OrganizerID),
		Title:                      row.Title,
		Description:                row.Description.String,
		Category:                   row.Category,
		Status:                     row.Status,
		BannerUrl:                  row.BannerUrl.String,
		GooglePlaceID:              row.GooglePlaceID,
		LocationName:               row.LocationName,
		City:                       row.City,
		Vibe:                       row.Vibe,
		OrganizerAbsorbsServiceFee: row.OrganizerAbsorbsServiceFee,
		CommissionRateBps:          row.CommissionRateBps,
		CommissionPerTicketBani:    row.CommissionPerTicketBani,
		CommissionPerOrderBani:     row.CommissionPerOrderBani,
		ExternalTicketURL:          row.ExternalTicketUrl.String,
		VATPercentage:              vatResponse(row.VatPercentage),
		Latitude:                   row.Latitude,
		Longitude:                  row.Longitude,
		StartTime:                  row.StartTime.Time,
		EndTime:                    row.EndTime.Time,
		PublishAt:                  publishAt,
		IsLive:                     common.PgBoolToBool(row.IsLive),
		CreatedAt:                  row.CreatedAt.Time,
		UpdatedAt:                  updatedAt,
		TicketTypes:                tickets,
		TicketTypesRevision:        ticketTypesRevision(tickets, row.ExternalTicketUrl.String, row.OrganizerAbsorbsServiceFee, vatResponse(row.VatPercentage)),
		Lineup:                     lineup,
		Stats: EventStatsResponse{
			TotalCheckIns:       row.TotalCheckIns,
			UserHasCheckedIn:    nil,
			IsFavorited:         nil,
			TotalTicketsSold:    &ticketsSold,
			TotalTicketsScanned: &ticketsScanned,
			TotalRevenueRon:     &revenue,
			InterestedCount:     &interested,
			GoingCount:          &going,
			TicketHolderCount:   &ticketHolders,
		},
	}
}

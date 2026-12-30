package events

import (
	"encoding/json"
	"pulse-api/internal/offers"
	"time"
)

type TicketTypeInput struct {
	offers.Input
	SessionIDs  []string `json:"sessionIds,omitempty"`
	Name        string   `json:"name"`
	PriceRon    int32    `json:"priceRon"`
	Capacity    int32    `json:"capacity"`
	StartSales  string   `json:"startSales"`
	EndSales    string   `json:"endSales"`
	Description string   `json:"description"`
}

type ArtistInput struct {
	Name            string `json:"name"`
	ImageURL        string `json:"imageUrl"`
	Stage           string `json:"stage"`
	PerformanceTime string `json:"performanceTime"`
	SpotifyURL      string `json:"spotifyUrl"`
	IsHeadliner     bool   `json:"isHeadliner"`
	Source          string `json:"source"`
}

type CreateEventRequest struct {
	LocationSelection          json.RawMessage   `json:"locationSelection,omitempty"`
	LocationAddress            *string           `json:"locationAddress,omitempty"`
	AccessStartsAt             *time.Time        `json:"accessStartsAt,omitempty"`
	AccessEndsAt               *time.Time        `json:"accessEndsAt,omitempty"`
	Program                    *EventProgram     `json:"program,omitempty"`
	VATPercentage              *float64          `json:"vatPercentage"`
	Title                      string            `json:"title"`
	Description                string            `json:"description"`
	Category                   string            `json:"category"`
	BannerUrl                  string            `json:"bannerUrl"`
	GooglePlaceId              string            `json:"googlePlaceId"`
	LocationName               string            `json:"locationName"`
	City                       string            `json:"city"`
	Vibe                       string            `json:"vibe"`
	OrganizerAbsorbsServiceFee bool              `json:"organizerAbsorbsServiceFee"`
	ExternalTicketURL          string            `json:"externalTicketUrl"`
	Latitude                   float64           `json:"latitude"`
	Longitude                  float64           `json:"longitude"`
	StartTime                  string            `json:"startTime"`
	EndTime                    string            `json:"endTime"`
	Status                     string            `json:"status"`
	PublishAt                  *string           `json:"publishAt,omitempty"`
	TicketTypes                []TicketTypeInput `json:"ticketTypes"`
	Lineup                     []ArtistInput     `json:"lineup"`
}

type EditTicketTypeInput struct {
	offers.Input
	SessionIDs  []string `json:"sessionIds,omitempty"`
	ID          *string  `json:"id,omitempty"`
	Name        string   `json:"name"`
	PriceRon    int32    `json:"priceRon"`
	Capacity    int32    `json:"capacity"`
	Description string   `json:"description"`
	StartSales  string   `json:"startSales"`
	EndSales    string   `json:"endSales"`
}

type EditEventRequest struct {
	LocationSelection          json.RawMessage       `json:"locationSelection,omitempty"`
	LocationAddress            *string               `json:"locationAddress,omitempty"`
	AccessStartsAt             *time.Time            `json:"accessStartsAt,omitempty"`
	AccessEndsAt               *time.Time            `json:"accessEndsAt,omitempty"`
	Program                    *EventProgram         `json:"program,omitempty"`
	ExpectedUpdatedAt          json.RawMessage       `json:"expectedUpdatedAt,omitempty"`
	VATPercentage              *float64              `json:"vatPercentage"`
	Title                      string                `json:"title"`
	Category                   string                `json:"category"`
	StartTime                  string                `json:"startTime"`
	EndTime                    string                `json:"endTime"`
	LocationName               string                `json:"locationName"`
	City                       string                `json:"city"`
	Vibe                       string                `json:"vibe"`
	OrganizerAbsorbsServiceFee bool                  `json:"organizerAbsorbsServiceFee"`
	ExternalTicketURL          string                `json:"externalTicketUrl"`
	Latitude                   float64               `json:"latitude"`
	Longitude                  float64               `json:"longitude"`
	GooglePlaceID              string                `json:"googlePlaceId"`
	Description                string                `json:"description"`
	Status                     string                `json:"status"`
	PublishAt                  *string               `json:"publishAt,omitempty"`
	BannerURL                  *string               `json:"bannerUrl,omitempty"`
	TicketTypes                []EditTicketTypeInput `json:"ticketTypes"`
	TicketTypesRevision        string                `json:"ticketTypesRevision"`
	RemovedTicketTypeIDs       []string              `json:"removedTicketTypeIds"`
	Lineup                     *[]ArtistInput        `json:"lineup"`
}

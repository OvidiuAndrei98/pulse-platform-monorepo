package tickets

import (
	"math"
	db "pulse-api/db/generated"
	"pulse-api/internal/common"
	"pulse-api/internal/offers"
)

type OrderStatus string

const (
	OrderStatusPending   OrderStatus = "pending"
	OrderStatusCompleted OrderStatus = "completed"
	OrderStatusCanceled  OrderStatus = "canceled"
	OrderStatusRefunded  OrderStatus = "refunded"
)

type OrderResponse struct {
	ID                    string      `json:"id"`
	UserID                string      `json:"userId"`
	EventID               string      `json:"eventId"`
	Email                 string      `json:"email"`
	StripePaymentIntentID string      `json:"stripePaymentIntentId,omitempty"`
	Status                OrderStatus `json:"status"`
	TotalAmount           int32       `json:"totalAmount"`
	CreatedAt             string      `json:"createdAt"`
}

func MapOrder(order db.Orders) OrderResponse {
	return OrderResponse{
		ID:                    common.UUIDToString(order.ID),
		UserID:                common.UUIDToString(order.UserID),
		EventID:               common.UUIDToString(order.EventID),
		Email:                 order.Email,
		StripePaymentIntentID: order.StripePaymentIntentID.String,
		Status:                OrderStatus(order.Status),
		TotalAmount:           order.TotalAmount,
		CreatedAt:             common.TimestampToString(order.CreatedAt),
	}
}

type TicketTypesResponse struct {
	offers.Terms
	GroupCount  int32    `json:"groupCount,omitempty"`
	SessionIDs  []string `json:"sessionIds,omitempty"`
	ID          string   `json:"id"`
	EventID     string   `json:"eventId"`
	Name        string   `json:"name"`
	PriceRon    int32    `json:"priceRon"`
	Capacity    int32    `json:"capacity"`
	TicketsSold int32    `json:"ticketsSold"`
	StartSales  string   `json:"startSales"`
	EndSales    string   `json:"endSales"`
	CreatedAt   string   `json:"createdAt"`
	UpdatedAt   string   `json:"updatedAt"`
	Description string   `json:"description,omitempty"`
}

type TicketValidationResponse struct {
	Reason          string `json:"reason,omitempty"`
	GateLabel       string `json:"gateLabel,omitempty"`
	Replayed        bool   `json:"replayed,omitempty"`
	EventID         string `json:"eventId,omitempty"`
	InvitationLabel string `json:"invitationLabel,omitempty"`
	Holder          string `json:"holder,omitempty"`
	Status          string `json:"status"`
	TicketID        string `json:"ticketId"`
	TicketType      string `json:"ticketType"`
	EventTitle      string `json:"eventTitle"`
	ValidatedAt     string `json:"validatedAt"`
}

type ValidationScanHistoryItem struct {
	TicketID     string              `json:"ticketId"`
	TicketType   string              `json:"ticketType"`
	TicketTypeID string              `json:"ticketTypeId,omitempty"`
	Kind         string              `json:"kind"`
	Source       string              `json:"source,omitempty"`
	ValidatedAt  string              `json:"validatedAt"`
	ScannedBy    ValidationScanActor `json:"scannedBy"`
}

type ValidationScanActor struct {
	UserID          string `json:"userId,omitempty"`
	ScannerAccessID string `json:"scannerAccessId,omitempty"`
	Name            string `json:"name"`
	Kind            string `json:"kind"`
}

type HistoryGate struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type ValidationScanHistoryResponse struct {
	Archived   bool                        `json:"archived"`
	Gates      []HistoryGate               `json:"gates,omitempty"`
	TotalScans int64                       `json:"totalScans"`
	Scans      []ValidationScanHistoryItem `json:"scans"`
	NextCursor string                      `json:"nextCursor,omitempty"`
}

type UserTicketResponse struct {
	TransferBlocked        bool     `json:"transferBlocked,omitempty"`
	BannerURL              string   `json:"bannerUrl,omitempty"`
	WalletProviders        []string `json:"walletProviders,omitempty"`
	AccessStartsAt         string   `json:"accessStartsAt,omitempty"`
	AccessEndsAt           string   `json:"accessEndsAt,omitempty"`
	AdmissionBlocked       bool     `json:"admissionBlocked,omitempty"`
	SessionIDs             []string `json:"sessionIds,omitempty"`
	TransferDeadline       string   `json:"transferDeadline,omitempty"`
	AssignedRecipientID    string   `json:"assignedRecipientId,omitempty"`
	TicketPriceBani        int64    `json:"ticketPriceBani"`
	TicketingFeeBani       int64    `json:"ticketingFeeBani"`
	PaidTotalBani          int64    `json:"paidTotalBani"`
	VatPercentage          *float64 `json:"vatPercentage,omitempty"`
	VatAmountBani          *int64   `json:"vatAmountBani,omitempty"`
	ID                     string   `json:"id"`
	OrderID                string   `json:"orderId,omitempty"`
	EventID                string   `json:"eventId"`
	ValidationHash         string   `json:"validationHash"`
	ManualCode             string   `json:"manualCode,omitempty"`
	IsValidated            bool     `json:"isValidated"`
	ValidatedAt            string   `json:"validatedAt,omitempty"`
	TicketTypeName         string   `json:"ticketTypeName"`
	EventTitle             string   `json:"eventTitle"`
	LocationName           string   `json:"locationName"`
	StartTime              string   `json:"startTime"`
	EndTime                string   `json:"endTime"`
	PriceRon               int32    `json:"priceRon"`
	OrganizerCompanyName   string   `json:"organizerCompanyName"`
	OrganizerCui           string   `json:"organizerCui"`
	OrganizerFiscalAddress string   `json:"organizerFiscalAddress"`
}

type UserOrderResponse struct {
	RescheduleRefund         string                 `json:"rescheduleRefund,omitempty"`
	TicketRecipients         []OrderTicketRecipient `json:"ticketRecipients,omitempty"`
	PaymentAttemptedAt       string                 `json:"paymentAttemptedAt,omitempty"`
	ID                       string                 `json:"id"`
	Status                   string                 `json:"status"`
	TotalAmountRon           int32                  `json:"totalAmountRon"`
	OrderTotalBani           int64                  `json:"orderTotalBani"`
	PaidTotalBani            int64                  `json:"paidTotalBani"`
	RefundedAmountBani       int64                  `json:"refundedAmountBani"`
	StripeRefundStatus       string                 `json:"stripeRefundStatus"`
	CreatedAt                string                 `json:"createdAt"`
	StripePaymentIntentID    string                 `json:"stripePaymentIntentId,omitempty"`
	EventID                  string                 `json:"eventId"`
	EventTitle               string                 `json:"eventTitle"`
	LocationName             string                 `json:"locationName"`
	StartTime                string                 `json:"startTime"`
	InvoiceRequested         bool                   `json:"invoiceRequested"`
	InvoiceStatus            string                 `json:"invoiceStatus,omitempty"`
	InvoiceSeries            string                 `json:"invoiceSeries,omitempty"`
	InvoiceNumber            string                 `json:"invoiceNumber,omitempty"`
	InvoiceDocumentURL       string                 `json:"invoiceDocumentUrl,omitempty"`
	InvoiceIssuedAt          string                 `json:"invoiceIssuedAt,omitempty"`
	RefundInvoiceStatus      string                 `json:"refundInvoiceStatus,omitempty"`
	RefundInvoiceSeries      string                 `json:"refundInvoiceSeries,omitempty"`
	RefundInvoiceNumber      string                 `json:"refundInvoiceNumber,omitempty"`
	RefundInvoiceDocumentURL string                 `json:"refundInvoiceDocumentUrl,omitempty"`
	RefundInvoiceIssuedAt    string                 `json:"refundInvoiceIssuedAt,omitempty"`
}

type OrderTicketRecipient struct {
	TicketID string `json:"ticketId,omitempty"`
	Name     string `json:"name"`
	Status   string `json:"status"`
}

type ValidationEventResponse struct {
	AccessStartsAt string `json:"accessStartsAt,omitempty"`
	AccessEndsAt   string `json:"accessEndsAt,omitempty"`
	BannerURL      string `json:"bannerUrl,omitempty"`
	ID             string `json:"id"`
	Title          string `json:"title"`
	StartTime      string `json:"startTime"`
	EndTime        string `json:"endTime"`
	Status         string `json:"status"`
	LocationName   string `json:"locationName"`
	CanManage      bool   `json:"canManage"`
}

type ValidationStaffResponse struct {
	Online    bool   `json:"online"`
	ID        string `json:"id"`
	Username  string `json:"username"`
	Email     string `json:"email"`
	CreatedAt string `json:"createdAt"`
}

func MapValidationEvent(event db.ListValidationEventsRow) ValidationEventResponse {
	return ValidationEventResponse{
		BannerURL:      event.BannerUrl,
		ID:             common.UUIDToString(event.ID),
		Title:          event.Title,
		StartTime:      common.TimestampToString(event.StartTime),
		AccessStartsAt: common.TimestampToString(event.AccessStartsAt), AccessEndsAt: common.TimestampToString(event.AccessEndsAt),
		EndTime:      common.TimestampToString(event.EndTime),
		Status:       event.Status,
		LocationName: event.LocationName,
		CanManage:    event.CanManage,
	}
}

type ScannerAccessResponse struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	StartsAt  string `json:"startsAt"`
	EndsAt    string `json:"endsAt"`
	RevokedAt string `json:"revokedAt,omitempty"`
	CreatedAt string `json:"createdAt"`
}

type CreateScannerAccessResponse struct {
	ScannerAccessResponse
	URL string `json:"url"`
}

type ScannerSessionResponse struct {
	AccessStartsAt string `json:"accessStartsAt,omitempty"`
	AccessEndsAt   string `json:"accessEndsAt,omitempty"`
	SessionToken   string `json:"sessionToken"`
	Label          string `json:"label"`
	EventTitle     string `json:"eventTitle"`
	LocationName   string `json:"locationName"`
	ExpiresAt      string `json:"expiresAt"`
}

func MapScannerAccess(access db.ListScannerAccessRow) ScannerAccessResponse {
	return ScannerAccessResponse{
		ID:        common.UUIDToString(access.ID),
		Label:     access.Label,
		StartsAt:  common.TimestampToString(access.StartsAt),
		EndsAt:    common.TimestampToString(access.EndsAt),
		RevokedAt: common.TimestampToString(access.RevokedAt),
		CreatedAt: common.TimestampToString(access.CreatedAt),
	}
}

func MapValidationStaff(member db.ListValidationStaffRow) ValidationStaffResponse {
	return ValidationStaffResponse{
		Online:    member.Online,
		ID:        common.UUIDToString(member.ID),
		Username:  member.Username,
		Email:     member.Email,
		CreatedAt: common.TimestampToString(member.CreatedAt),
	}
}

func MapTicketTypesList(t db.TicketTypes) TicketTypesResponse {
	terms, _ := offers.Decode(t.GroupOffer, t.AccessPolicy)
	result := TicketTypesResponse{
		Terms:       terms,
		ID:          common.UUIDToString(t.ID),
		EventID:     common.UUIDToString(t.EventID),
		Name:        t.Name,
		PriceRon:    t.PriceRon,
		Capacity:    t.Capacity,
		TicketsSold: t.TicketsSold,
		StartSales:  common.TimestampToString(t.StartSales),
		EndSales:    common.TimestampToString(t.EndSales),
		CreatedAt:   common.TimestampToString(t.CreatedAt),
		UpdatedAt:   common.TimestampToString(t.UpdatedAt),
		Description: t.Description.String,
	}
	for _, id := range t.SessionIds {
		result.SessionIDs = append(result.SessionIDs, common.UUIDToString(id))
	}
	return result
}

func MapTicketValidationResponse(t db.GetTicketByHashRow) TicketValidationResponse {
	return TicketValidationResponse{
		Status:   "validated",
		TicketID: common.UUIDToString(t.ID), EventID: common.UUIDToString(t.EventID),
		TicketType:  t.TicketTypeName,
		EventTitle:  t.EventTitle,
		ValidatedAt: common.TimestampToString(t.ValidatedAt),
	}
}

func MapUserTicket(ticket db.GetUserTicketsRow) UserTicketResponse {
	result := UserTicketResponse{
		TransferBlocked:  ticket.OfflineCredentialExposed,
		BannerURL:        ticket.BannerUrl,
		AdmissionBlocked: ticket.AdmissionBlocked,
		TicketPriceBani:  ticket.TicketPriceBani,
		TicketingFeeBani: ticket.TicketFeeBani,
		PaidTotalBani:    ticket.TicketPriceBani + ticket.TicketFeeBani,
		ID:               common.UUIDToString(ticket.ID),
		OrderID:          common.UUIDToString(ticket.OrderID),
		EventID:          common.UUIDToString(ticket.EventID),
		ValidationHash:   ticket.ValidationHash,
		ManualCode:       ticket.ManualCode,
		IsValidated:      ticket.IsValidated,
		ValidatedAt:      common.TimestampToString(ticket.ValidatedAt),
		TicketTypeName:   ticket.TicketTypeName,
		EventTitle:       ticket.EventTitle,
		LocationName:     ticket.LocationName,
		StartTime:        common.TimestampToString(ticket.StartTime),
		AccessStartsAt:   common.TimestampToString(ticket.AccessStartsAt), AccessEndsAt: common.TimestampToString(ticket.AccessEndsAt),
		EndTime:                common.TimestampToString(ticket.EndTime),
		PriceRon:               ticket.UnitPriceRon,
		OrganizerCompanyName:   ticket.OrganizerCompanyName,
		OrganizerCui:           ticket.OrganizerCui,
		OrganizerFiscalAddress: ticket.OrganizerFiscalAddress,
	}
	if ticket.TransferDeadline.Valid && ticket.TransferDeadline.InfinityModifier == 0 && !ticket.AdmissionBlocked && !ticket.IsValidated && !ticket.OfflineCredentialExposed {
		result.TransferDeadline = common.TimestampToString(ticket.TransferDeadline)
	}
	if ticket.AdmissionBlocked {
		result.ManualCode = ""
	}
	for _, id := range ticket.SessionIds {
		result.SessionIDs = append(result.SessionIDs, common.UUIDToString(id))
	}
	if rate, err := ticket.TicketVatPercentage.Float64Value(); err == nil && rate.Valid {
		result.VatPercentage = &rate.Float64
		// Prices already include VAT; never add it a second time to the total.
		vat := int64(math.Round(float64(result.PaidTotalBani) * rate.Float64 / (100 + rate.Float64)))
		result.VatAmountBani = &vat
	}
	return result
}

func MapUserOrder(order db.ListUserOrdersRow) UserOrderResponse {
	return UserOrderResponse{
		RescheduleRefund:   order.RescheduleRefund,
		PaymentAttemptedAt: common.TimestampToString(order.PaymentAttemptedAt),
		ID:                 common.UUIDToString(order.ID),
		Status:             string(order.Status),
		TotalAmountRon:     order.TotalAmount,
		OrderTotalBani:     order.PaidTotalBani,
		// Legacy alias: this is the checkout quote, not proof of payment.
		// Keep it for installed clients; new displays use OrderTotalBani + Status.
		PaidTotalBani:            order.PaidTotalBani,
		RefundedAmountBani:       order.RefundedAmountBani,
		StripeRefundStatus:       order.StripeRefundStatus,
		CreatedAt:                common.TimestampToString(order.CreatedAt),
		StripePaymentIntentID:    order.StripePaymentIntentID.String,
		EventID:                  common.UUIDToString(order.EventID),
		EventTitle:               order.EventTitle,
		LocationName:             order.LocationName,
		StartTime:                common.TimestampToString(order.StartTime),
		InvoiceRequested:         order.InvoiceRequested,
		InvoiceStatus:            order.InvoiceStatus.String,
		InvoiceSeries:            order.InvoiceSeries.String,
		InvoiceNumber:            order.InvoiceNumber.String,
		InvoiceDocumentURL:       order.InvoiceDocumentUrl.String,
		InvoiceIssuedAt:          common.TimestampToString(order.InvoiceIssuedAt),
		RefundInvoiceStatus:      order.RefundInvoiceStatus.String,
		RefundInvoiceSeries:      order.RefundInvoiceSeries.String,
		RefundInvoiceNumber:      order.RefundInvoiceNumber.String,
		RefundInvoiceDocumentURL: order.RefundInvoiceDocumentUrl.String,
		RefundInvoiceIssuedAt:    common.TimestampToString(order.RefundInvoiceIssuedAt),
	}
}

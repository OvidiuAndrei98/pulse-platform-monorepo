package invoicing

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	db "pulse-api/db/generated"
)

const ticketingFeeCode = "SPOTTR-TICKETING-PROCESSING"

var errUncertainTicketCredit = errors.New("Verifică la furnizor dacă a fost emisă stornarea parțială. Retrimiterea este blocată")

// Persist only what cannot be reconstructed from the order. The billing
// address is read from the purchase, never from the user's current profile.
type creditSource struct {
	PartyHash     [32]byte
	IssueDate     string
	EventTitle    string
	VATName       string
	VATPercentage float64
	Tickets       []InvoiceItem
	FeeBani       int64
}

func invoicePartyHash(r InvoiceRequest) [32]byte {
	fields, _ := json.Marshal([]string{
		r.InvoiceID, r.OrderID, r.CompanyVATCode, r.CustomerEmail, r.CustomerType,
		r.CustomerName, r.CustomerTaxID, r.CustomerRegNumber, r.CustomerAddress,
		r.CustomerCity, r.CustomerCounty, r.CustomerSector, r.CustomerCountry,
	})
	return sha256.Sum256(fields)
}

func snapshotCreditSource(r InvoiceRequest) ([]byte, error) {
	if len(r.Items) < 2 {
		return nil, errors.New("Lipsesc pozițiile facturii")
	}
	fee := r.Items[len(r.Items)-1]
	if fee.Code != ticketingFeeCode || fee.Quantity != 1 || fee.UnitPrice <= 0 {
		return nil, errors.New("Taxa de ticketing nu poate fi identificată")
	}
	return json.Marshal(creditSource{
		PartyHash: invoicePartyHash(r), IssueDate: r.IssueDate.Format(time.DateOnly),
		EventTitle: r.EventTitle, VATName: r.VATName, VATPercentage: r.VATPercentage,
		Tickets: r.Items[:len(r.Items)-1], FeeBani: int64(math.Round(fee.UnitPrice * 100)),
	})
}

func ticketCreditRequest(original InvoiceRequest, data db.GetBillingInvoiceRefundIssueDataRow, amountBani, feeBani int64, now time.Time) (InvoiceRequest, error) {
	var src creditSource
	series, number := strings.TrimSpace(data.OriginalSeries.String), strings.TrimSpace(data.OriginalNumber.String)
	if err := json.Unmarshal(data.Snapshot, &src); err != nil || src.PartyHash != invoicePartyHash(original) ||
		series == "" || number == "" || amountBani <= 0 || feeBani <= 0 || src.FeeBani != feeBani ||
		src.VATName == "" || src.VATPercentage < 0 || src.VATPercentage > 100 {
		return InvoiceRequest{}, errors.New("Verifică datele și pozițiile facturii originale")
	}
	date, err := time.Parse(time.DateOnly, src.IssueDate)
	if err != nil {
		return InvoiceRequest{}, errors.New("Data facturii originale este invalidă")
	}
	// Ticket prices are whole RON after discounts. Check every line against
	// the remaining confirmed amount before multiplying, without rounding.
	remaining := amountBani
	for i, item := range src.Tickets {
		if !strings.HasPrefix(item.Code, "SPOTTR-") || item.Code == ticketingFeeCode ||
			item.Quantity <= 0 || item.UnitPrice <= 0 || item.UnitPrice != math.Trunc(item.UnitPrice) ||
			item.UnitPrice > float64(remaining/100/int64(item.Quantity)) {
			return InvoiceRequest{}, errors.New("Poziție de bilet invalidă pentru stornare")
		}
		remaining -= int64(item.UnitPrice) * 100 * int64(item.Quantity)
		src.Tickets[i].Quantity = -item.Quantity
	}
	if remaining != 0 {
		return InvoiceRequest{}, errors.New("Valoarea biletelor diferă de suma rambursată")
	}
	original.IssueDate = now.In(bucharestLocation())
	original.CreditReference = fmt.Sprintf("Stornare parțială bilete aferente facturii %s nr. %s din %s", series, number, date.Format("02.01.2006"))
	original.EventTitle, original.Items = src.EventTitle, src.Tickets
	original.VATName, original.VATPercentage = src.VATName, src.VATPercentage
	original.PaymentIntentID = ""
	original.Total = -float64(amountBani) / 100
	return original, nil
}

func (s *Service) issueTicketCredit(ctx context.Context, job db.BillingInvoiceRefunds, data db.GetBillingInvoiceRefundIssueDataRow, provider invoiceProvider, apiToken string) (InvoiceResult, error) {
	order, err := s.queries.GetBillingInvoiceIssueData(ctx, job.BillingInvoiceID)
	if err != nil || !order.ConfirmedTicketReturn || order.OrderID != job.OrderID || order.OrganizerID != job.OrganizerID ||
		!order.IntegrationEnabled || order.ConfiguredProvider != data.Provider || order.CompanyVatCode != data.CompanyVatCode ||
		order.AccountEmail != data.AccountEmail {
		return InvoiceResult{}, errors.New("Verifică rambursarea și emitentul facturii originale")
	}
	amount := int64(order.TotalAmount) * 100
	credit, err := ticketCreditRequest(orderInvoiceRequest(order, apiToken), data, amount, int64(order.CustomerTicketingFeeBani), time.Now())
	if err != nil {
		return InvoiceResult{}, err
	}
	// Commit before the HTTP request. A crash or ambiguous response must
	// never become a second credit, even when the refund later becomes full.
	n, err := s.queries.BeginPartialInvoiceCredit(ctx, db.BeginPartialInvoiceCreditParams{
		RefundID: job.ID, ClaimedAt: job.UpdatedAt, CompanyVatCode: data.CompanyVatCode, AmountBani: amount,
	})
	if err != nil || n != 1 {
		return InvoiceResult{}, errors.New("Verifică starea stornării parțiale înainte de emitere")
	}
	result, err := provider.Issue(ctx, credit)
	if err != nil || strings.TrimSpace(result.Number) == "" ||
		(result.Number == data.OriginalNumber.String && (result.Series == "" || result.Series == data.OriginalSeries.String)) {
		return InvoiceResult{}, errUncertainTicketCredit
	}
	return result, nil
}

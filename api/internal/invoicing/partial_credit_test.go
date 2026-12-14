package invoicing

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	db "pulse-api/db/generated"
)

func creditFixture(t *testing.T) (InvoiceRequest, db.GetBillingInvoiceRefundIssueDataRow) {
	t.Helper()
	r := invoiceFixture()
	r.Items = appendCustomerTicketingFee([]InvoiceItem{
		{Name: "Bilet redus", Code: "SPOTTR-111111111111", Quantity: 2, UnitPrice: 3},
		{Name: "Bilet", Code: "SPOTTR-222222222222", Quantity: 1, UnitPrice: 4},
	}, 205)
	r.Total = 12.05
	r.SendEmail, r.SendToSPV = true, true
	snapshot, err := snapshotCreditSource(r)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(snapshot), r.APIToken) || strings.Contains(string(snapshot), r.CustomerEmail) ||
		strings.Contains(string(snapshot), ticketingFeeCode) {
		t.Fatal("snapshot includes credentials, contact details or a fee line")
	}
	return r, db.GetBillingInvoiceRefundIssueDataRow{
		OriginalSeries: optionalText("FCT"), OriginalNumber: optionalText("0042"), Snapshot: snapshot,
	}
}

func TestTicketCreditProviderPayload(t *testing.T) {
	for _, name := range []string{ProviderOblio, ProviderSmartBill} {
		t.Run(name, func(t *testing.T) {
			original, data := creditFixture(t)
			credit, err := ticketCreditRequest(original, data, 1000, 205, time.Date(2026, 12, 14, 23, 0, 0, 0, time.UTC))
			if err != nil || credit.Total != -10 {
				t.Fatal("wrong credit", credit.Total, err)
			}
			var payload map[string]any
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/authorize/token" {
					_, _ = io.WriteString(w, `{"access_token":"fake"}`)
					return
				}
				if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
					t.Error(err)
				}
				switch r.URL.Path {
				case "/docs/invoice":
					_, _ = io.WriteString(w, `{"status":200,"data":{"number":"0043","seriesName":"FCT"}}`)
				case "/invoice/v2":
					_, _ = io.WriteString(w, `{"number":"0043","series":"FCT"}`)
				default:
					t.Errorf("unexpected path %s", r.URL.Path)
					http.NotFound(w, r)
				}
			}))
			defer server.Close()
			var provider invoiceProvider
			vat := "vatPercentage"
			if name == ProviderOblio {
				p := newOblioProvider(server.Client())
				p.baseURL = server.URL
				provider = p
			} else {
				p := newSmartBillProvider(server.Client())
				p.baseURL = server.URL
				provider = p
				vat = "taxPercentage"
			}
			result, err := provider.Issue(context.Background(), credit)
			if err != nil || result.Number != "0043" {
				t.Fatal(result.Number, err)
			}
			for _, k := range []string{"collect", "collectDate", "payment", "paymentDate", "referenceDocument", "orderNumber"} {
				if _, exists := payload[k]; exists {
					t.Fatalf("unexpected %s on a credit", k)
				}
			}
			if payload["issueDate"] != "2026-12-15" || !strings.Contains(payload["mentions"].(string), "FCT nr. 0042 din 10.09.2026") {
				t.Fatal("wrong issue date or original reference")
			}
			if name == ProviderOblio && (payload["idempotencyKey"] != "spottr-credit-tickets-order-1" ||
				payload["spvExtern"] != float64(1) || payload["sendEmail"] != float64(1)) {
				t.Fatal("incorrect Oblio dispatch settings")
			}
			if name == ProviderSmartBill && payload["sendEmail"] != true {
				t.Fatal("incorrect SmartBill delivery settings")
			}
			lines := payload["products"].([]any)
			if len(lines) != 2 {
				t.Fatal("unexpected fee or missing ticket")
			}
			for i, raw := range lines {
				line := raw.(map[string]any)
				ticket := original.Items[i]
				if line["quantity"] != -float64(ticket.Quantity) || line["price"] != ticket.UnitPrice ||
					line["code"] != ticket.Code || line[vat] != original.VATPercentage {
					t.Fatal("incorrect credit line", i)
				}
			}
		})
	}
}

func TestTicketCreditRefusesUnsafeSource(t *testing.T) {
	for _, scenario := range []string{"buyer", "issuer", "amount", "fee", "missing", "reference", "feeAsTicket", "negative", "oversized"} {
		t.Run(scenario, func(t *testing.T) {
			r, d := creditFixture(t)
			var src creditSource
			if err := json.Unmarshal(d.Snapshot, &src); err != nil {
				t.Fatal(err)
			}
			switch scenario {
			case "buyer":
				r.CustomerEmail = "other@example.invalid"
			case "issuer":
				r.CompanyVATCode = "RO999"
			case "amount":
				src.Tickets[1].UnitPrice = 3
			case "fee":
				src.FeeBani++
			case "missing":
				src.Tickets = nil
			case "reference":
				d.OriginalNumber = optionalText("")
			case "feeAsTicket":
				src.Tickets[0].Code = ticketingFeeCode
			case "negative":
				src.Tickets[0].Quantity = -2
			case "oversized":
				src.Tickets[0].UnitPrice = 1e20
			}
			d.Snapshot, _ = json.Marshal(src)
			if _, err := ticketCreditRequest(r, d, 1000, 205, time.Now()); err == nil {
				t.Fatal("unsafe credit allowed")
			}
		})
	}
}

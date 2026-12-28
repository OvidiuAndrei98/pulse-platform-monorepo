package email

import (
	"bytes"
	"encoding/base64"
	"image/png"
	"io"
	"mime"
	"mime/multipart"
	"net/mail"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Exercise the production card renderer, QR encoder and MIME writer without SMTP.
// With go test -artifacts, ticket.html is a synthetic preview for browser QA.
func TestTicketCardShortCodeAndInlineQR(t *testing.T) {
	ticket := TicketDelivery{ID: "00000000-0000-4000-8000-000000000001", TicketTypeName: "Acces general · TEST",
		StartTime: time.Date(2030, 12, 11, 21, 0, 0, 0, time.UTC), ValidationHash: strings.Repeat("a2b3c4d5", 8), ManualCode: "ABCD2345EFGH"}
	cards, images, err := renderTicketCards([]TicketDelivery{ticket}, "Noapte de test", "București · Sala de test")
	if err != nil || len(images) != 1 {
		t.Fatalf("rendered %d images: %v", len(images), err)
	}
	html := emailLayout("Confirmare de test", "Bilet de test", cards)
	raw, err := buildEmailMessage(mail.Address{Address: "sender@example.invalid"}, mail.Address{Address: "recipient@example.invalid"}, "Test", html, images)
	if err != nil {
		t.Fatal(err)
	}
	message, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	mimeType, params, err := mime.ParseMediaType(message.Header.Get("Content-Type"))
	if err != nil || mimeType != "multipart/related" {
		t.Fatal("missing related MIME parts")
	}
	reader := multipart.NewReader(message.Body, params["boundary"])
	next := func(want string) ([]byte, string) {
		t.Helper()
		part, err := reader.NextPart()
		if err != nil {
			t.Fatal(err)
		}
		defer part.Close()
		got, _, err := mime.ParseMediaType(part.Header.Get("Content-Type"))
		if err != nil || got != want {
			t.Fatalf("expected %s, got %s", want, got)
		}
		data, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, part))
		if err != nil {
			t.Fatal(err)
		}
		return data, strings.Trim(part.Header.Get("Content-ID"), "<>")
	}
	body, _ := next("text/html")
	markup := string(body)
	if strings.Count(markup, "ABCD 2345 EFGH") != 1 || !strings.Contains(markup, "11.12.2030 · 23:00") {
		t.Fatal("missing grouped manual code or local start")
	}
	for _, secret := range []string{ticket.ID, ticket.ValidationHash, ticket.ManualCode} {
		if strings.Contains(markup, secret) {
			t.Fatal("credential or internal identifier printed in HTML")
		}
	}
	qr, cid := next("image/png")
	if cid != "spottr-ticket-1" || strings.Count(markup, `src="cid:`+cid+`"`) != 1 {
		t.Fatal("QR attachment mismatch")
	}
	bitmap, err := png.DecodeConfig(bytes.NewReader(qr))
	if err != nil || bitmap.Width != 256 || bitmap.Height != 256 {
		t.Fatal("unexpected ticket QR image")
	}
	if _, err = reader.NextPart(); err != io.EOF {
		t.Fatal("unexpected attachment")
	}
	preview := strings.Replace(markup, "cid:"+cid, "data:image/png;base64,"+base64.StdEncoding.EncodeToString(qr), 1)
	if err = os.WriteFile(filepath.Join(t.ArtifactDir(), "ticket.html"), []byte(preview), 0600); err != nil {
		t.Fatal(err)
	}
}

package email

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	"html"
	"mime"
	"mime/multipart"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"net/url"
	"strings"
	"time"

	qrcode "github.com/skip2/go-qrcode"
)

type TicketDelivery struct {
	ID             string
	StartTime      time.Time
	TicketTypeName string
	ValidationHash string
	ManualCode     string
}

type inlineImage struct {
	contentID string
	filename  string
	data      []byte
}

var ErrDeliveryUncertain = fmt.Errorf("delivery not acknowledged")

type Mailer struct {
	smtpHost          string
	smtpPort          string
	from              string
	username          string
	password          string
	publicAPIURL      string
	publicAppURL      string
	recipientOverride string
}

func NewMailer(host, port, from, username, password, publicAPIURL, publicAppURL, recipientOverride string) *Mailer {
	return &Mailer{
		smtpHost:          strings.TrimSpace(host),
		smtpPort:          strings.TrimSpace(port),
		from:              strings.TrimSpace(from),
		username:          strings.TrimSpace(username),
		password:          password,
		publicAPIURL:      strings.TrimRight(publicAPIURL, "/"),
		publicAppURL:      strings.TrimRight(publicAppURL, "/"),
		recipientOverride: strings.TrimSpace(recipientOverride),
	}
}

func (m *Mailer) SendActivationEmail(ctx context.Context, toEmail, token string) error {
	activationLink := fmt.Sprintf("%s/api/v1/auth/activate?token=%s", m.publicAPIURL, url.QueryEscape(token))
	content := fmt.Sprintf(
		`<p style="margin:0 0 18px;color:#b8b8b8;font-size:15px;line-height:1.65">Bun venit pe Spottr. Confirmă adresa de email pentru a-ți activa contul.</p>
<a href="%s" style="display:inline-block;border-radius:999px;background:#ff0044;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 22px">Activează contul</a>
<p style="margin:22px 0 0;color:#777;font-size:12px;line-height:1.6">Dacă nu ai creat acest cont, poți ignora mesajul.</p>`,
		html.EscapeString(activationLink),
	)
	return m.sendHTML(ctx, toEmail, "Activeaza-ti contul Spottr", "Confirmă adresa de email pentru contul Spottr.", "Activează-ți contul", content)
}

func (m *Mailer) SendPasswordResetEmail(ctx context.Context, toEmail, token string) error {
	resetLink := fmt.Sprintf("%s/reset-password?token=%s", m.publicAppURL, url.QueryEscape(token))
	content := fmt.Sprintf(
		`<p style="margin:0 0 18px;color:#b8b8b8;font-size:15px;line-height:1.65">Am primit o solicitare de resetare a parolei contului tău Spottr.</p>
<a href="%s" style="display:inline-block;border-radius:999px;background:#ff0044;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 22px">Resetează parola</a>
<p style="margin:22px 0 0;color:#777;font-size:12px;line-height:1.6">Dacă nu ai cerut resetarea parolei, nu trebuie să faci nimic.</p>`,
		html.EscapeString(resetLink),
	)
	return m.sendHTML(ctx, toEmail, "Reseteaza parola contului Spottr", "Ai solicitat resetarea parolei Spottr.", "Resetare parolă", content)
}

func (m *Mailer) SendTicketConfirmationEmail(ctx context.Context, toEmail, eventTitle, locationName string, hasAccount, isFreeBooking bool, tickets []TicketDelivery) error {
	if len(tickets) == 0 {
		return nil
	}
	ticketCards, inlineImages, err := renderTicketCards(tickets, eventTitle, locationName)
	if err != nil {
		return err
	}

	buttonLabel := "Creează cont Spottr"
	buttonURL := m.publicAppURL + "/register"
	accountHint := "Creează un cont Spottr cu aceeași adresă de email, iar biletele vor fi asociate automat contului."
	if hasAccount {
		buttonLabel = "Vezi biletele în Spottr"
		buttonURL = m.publicAppURL + "/users/me/tickets"
		accountHint = "Codurile QR pentru acces sunt disponibile și în secțiunea Biletele tale din Spottr."
	}
	statusLabel, preheader, invoiceNote := ticketConfirmationCopy(isFreeBooking)

	content := fmt.Sprintf(
		`<div style="margin-bottom:20px;border-radius:16px;background:#111;padding:18px">
<div style="color:#ff0044;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">%s</div>
<div style="margin-top:8px;color:#fff;font-size:20px;font-weight:800;line-height:1.3">%s</div>
<div style="margin-top:7px;color:#999;font-size:14px">%s</div>
</div>
<p style="margin:0;color:#b8b8b8;font-size:14px;line-height:1.65">Biletele tale sunt pregătite. Păstrează acest mesaj și nu distribui codurile de acces.</p>
%s
<p style="margin:20px 0 14px;color:#999;font-size:13px;line-height:1.6">%s</p>
<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="#ff0044" style="border-radius:999px;background:#ff0044"><a href="%s" style="display:inline-block;border-radius:999px;background:#ff0044;color:#ffffff!important;-webkit-text-fill-color:#ffffff;text-decoration:none;font-weight:700;padding:13px 22px"><span style="color:#ffffff!important;-webkit-text-fill-color:#ffffff">%s</span></a></td></tr></table>
	%s`,
		html.EscapeString(statusLabel),
		html.EscapeString(eventTitle),
		html.EscapeString(locationName),
		ticketCards,
		html.EscapeString(accountHint),
		html.EscapeString(buttonURL),
		html.EscapeString(buttonLabel),
		invoiceNote,
	)

	return m.sendHTML(
		ctx,
		toEmail,
		"Biletele tale pentru "+sanitizeHeader(eventTitle),
		preheader,
		"Biletele tale sunt pregătite",
		content,
		inlineImages...,
	)
}

func renderTicketCards(tickets []TicketDelivery, eventTitle, locationName string) (string, []inlineImage, error) {
	var ticketCards strings.Builder
	inlineImages := make([]inlineImage, 0, len(tickets))
	for index, ticket := range tickets {
		qrPNG, err := qrcode.Encode(ticket.ValidationHash, qrcode.Medium, 256)
		if err != nil {
			return "", nil, fmt.Errorf("codul QR pentru bilet nu a putut fi generat: %w", err)
		}
		contentID := fmt.Sprintf("spottr-ticket-%d", index+1)
		inlineImages = append(inlineImages, inlineImage{
			contentID: contentID,
			filename:  contentID + ".png",
			data:      qrPNG,
		})
		ticketCards.WriteString(`<div style="margin-top:20px">`)
		ticketCards.WriteString(renderTicketCard(ticket, eventTitle, locationName, contentID))
		ticketCards.WriteString("</div>")
	}
	return ticketCards.String(), inlineImages, nil
}

func ticketConfirmationCopy(isFreeBooking bool) (statusLabel, preheader, invoiceNote string) {
	if isFreeBooking {
		return "Rezervare confirmată",
			"Rezervarea a fost confirmată, iar biletul tău gratuit este pregătit.",
			""
	}
	return "Plată confirmată",
		"Plata a fost confirmată, iar biletele tale sunt pregătite.",
		`<p style="margin:22px 0 0;border-top:1px solid #252525;padding-top:16px;color:#777;font-size:12px;line-height:1.6">Factura fiscală este emisă și trimisă separat de operatorul de facturare al organizatorului.</p>`
}

func (m *Mailer) sendHTML(ctx context.Context, toEmail, subject, preheader, title, content string, inlineImages ...inlineImage) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	default:
	}
	if m.smtpHost == "" || m.smtpPort == "" {
		return fmt.Errorf("configuratia SMTP este incompleta")
	}

	sender, err := mail.ParseAddress(m.from)
	if err != nil {
		return fmt.Errorf("adresa SMTP_FROM este invalida: %w", err)
	}
	if sender.Name == "" {
		sender.Name = "SPOTTR"
	}
	recipient, deliverySubject, err := m.resolveDeliveryRecipient(toEmail, subject)
	if err != nil {
		return err
	}

	message, err := buildEmailMessage(*sender, recipient, deliverySubject, emailLayout(preheader, title, content), inlineImages)
	if err != nil {
		return fmt.Errorf("mesajul email Spottr nu a putut fi construit: %w", err)
	}

	var auth smtp.Auth
	if m.password != "" {
		auth = smtp.PlainAuth("", m.username, m.password, m.smtpHost)
	}
	if err := sendSMTP(ctx, m.smtpHost, m.smtpPort, auth, sender.Address, recipient.Address, message); err != nil {
		return fmt.Errorf("eroare trimitere email Spottr: %w", err)
	}
	return nil
}

// smtp.SendMail has no context or socket deadline. A stuck SMTP server must
// not outlive the delivery lease and allow a second worker to send concurrently.
func sendSMTP(ctx context.Context, host, port string, auth smtp.Auth, from, to string, message []byte) error {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", net.JoinHostPort(host, port))
	if err != nil {
		return err
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	deadline, _ := ctx.Deadline()
	if err := conn.SetDeadline(deadline); err != nil {
		return err
	}
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	defer client.Close()
	if ok, _ := client.Extension("STARTTLS"); ok {
		if err := client.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
			return err
		}
	}
	if auth != nil {
		if err := client.Auth(auth); err != nil {
			return err
		}
	}
	if err := client.Mail(from); err != nil {
		return err
	}
	if err := client.Rcpt(to); err != nil {
		return err
	}
	w, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(message); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("%w: %w", ErrDeliveryUncertain, err)
	}
	// DATA was acknowledged. A failure to QUIT does not undo delivery.
	_ = client.Quit()
	return nil
}

func (m *Mailer) resolveDeliveryRecipient(toEmail, subject string) (mail.Address, string, error) {
	intendedRecipient, err := mail.ParseAddress(strings.TrimSpace(toEmail))
	if err != nil {
		return mail.Address{}, "", fmt.Errorf("adresa destinatarului este invalida: %w", err)
	}
	if m.recipientOverride == "" {
		return *intendedRecipient, subject, nil
	}

	overrideRecipient, err := mail.ParseAddress(m.recipientOverride)
	if err != nil {
		return mail.Address{}, "", fmt.Errorf("SMTP_RECIPIENT_OVERRIDE este invalid: %w", err)
	}
	deliverySubject := fmt.Sprintf("[STAGING -> %s] %s", intendedRecipient.Address, subject)
	return *overrideRecipient, deliverySubject, nil
}

func buildEmailMessage(sender, recipient mail.Address, subject, body string, inlineImages []inlineImage) ([]byte, error) {
	var message bytes.Buffer
	fmt.Fprintf(
		&message,
		"From: %s\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\n",
		sender.String(),
		recipient.String(),
		mime.QEncoding.Encode("UTF-8", sanitizeHeader(subject)),
	)

	if len(inlineImages) == 0 {
		message.WriteString("Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n")
		message.WriteString(body)
		return message.Bytes(), nil
	}

	related := multipart.NewWriter(&message)
	fmt.Fprintf(&message, "Content-Type: multipart/related; boundary=%q\r\n\r\n", related.Boundary())

	htmlHeaders := make(textproto.MIMEHeader)
	htmlHeaders.Set("Content-Type", "text/html; charset=UTF-8")
	htmlHeaders.Set("Content-Transfer-Encoding", "base64")
	htmlPart, err := related.CreatePart(htmlHeaders)
	if err != nil {
		return nil, err
	}
	if _, err := htmlPart.Write([]byte(encodeMIMEBase64([]byte(body)))); err != nil {
		return nil, err
	}

	for _, image := range inlineImages {
		imageHeaders := make(textproto.MIMEHeader)
		imageHeaders.Set("Content-Type", "image/png; name="+mime.QEncoding.Encode("UTF-8", image.filename))
		imageHeaders.Set("Content-Transfer-Encoding", "base64")
		imageHeaders.Set("Content-ID", "<"+sanitizeHeader(image.contentID)+">")
		imageHeaders.Set("Content-Disposition", "inline; filename="+mime.QEncoding.Encode("UTF-8", image.filename))
		imagePart, err := related.CreatePart(imageHeaders)
		if err != nil {
			return nil, err
		}
		if _, err := imagePart.Write([]byte(encodeMIMEBase64(image.data))); err != nil {
			return nil, err
		}
	}

	if err := related.Close(); err != nil {
		return nil, err
	}
	return message.Bytes(), nil
}

func encodeMIMEBase64(data []byte) string {
	encoded := base64.StdEncoding.EncodeToString(data)
	var wrapped strings.Builder
	for len(encoded) > 76 {
		wrapped.WriteString(encoded[:76])
		wrapped.WriteString("\r\n")
		encoded = encoded[76:]
	}
	wrapped.WriteString(encoded)
	wrapped.WriteString("\r\n")
	return wrapped.String()
}

func emailLayout(preheader, title, content string) string {
	return fmt.Sprintf(
		`<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#080808;color:#fff;font-family:Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">%s</div>
<table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="background:#080808"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="max-width:580px;border:1px solid #242424;border-radius:22px;background:#0d0d0d;overflow:hidden">
<tr><td style="padding:24px 24px 18px;border-bottom:1px solid #242424"><div style="color:#fff;font-size:18px;font-weight:900;letter-spacing:.24em">SPOTTR<span style="color:#ff0044">.</span></div></td></tr>
<tr><td style="padding:26px 24px"><h1 style="margin:0 0 18px;color:#fff;font-size:26px;line-height:1.2">%s</h1>%s</td></tr>
<tr><td style="padding:18px 24px;border-top:1px solid #242424;color:#666;font-size:11px">spottr.ro</td></tr>
</table></td></tr></table></body></html>`,
		html.EscapeString(preheader),
		html.EscapeString(title),
		content,
	)
}

func sanitizeHeader(value string) string {
	return strings.TrimSpace(strings.NewReplacer("\r", " ", "\n", " ").Replace(value))
}

// Admin routing never uses the buyer recipient override.
func (m *Mailer) CanNotifyAdmin() bool {
	u, err := url.Parse(m.publicAppURL)
	return err == nil && u.Scheme == "https" && u.Host != "" && u.User == nil && m.recipientOverride == "" && m.from != "" && m.smtpHost != "" && m.smtpPort != "" && m.password != ""
}
func (m *Mailer) NotifyAdmin(ctx context.Context, to, path string) error {
	if !m.CanNotifyAdmin() || !strings.HasPrefix(path, "/admin/") {
		return fmt.Errorf("admin channel disabled")
	}
	return m.sendHTML(ctx, to, "Spottr Admin", "Verifică panoul de administrare.", "Spottr Admin", `<a href="`+html.EscapeString(strings.TrimRight(m.publicAppURL, "/")+path)+`">Deschide în Spottr Admin</a>`)
}

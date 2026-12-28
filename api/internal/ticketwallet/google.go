package ticketwallet

import (
	"bytes"
	"context"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type googleConfig struct {
	issuer, email, origin string
	key                   *rsa.PrivateKey
	client                *http.Client
}

func readGoogle(file, issuer, origin string) googleConfig {
	var a struct {
		Email string `json:"client_email"`
		Key   string `json:"private_key"`
	}
	raw, err := os.ReadFile(file)
	if err != nil || json.Unmarshal(raw, &a) != nil || a.Email == "" || issuer == "" || strings.Trim(issuer, "0123456789") != "" {
		return googleConfig{}
	}
	key, err := jwt.ParseRSAPrivateKeyFromPEM([]byte(a.Key))
	u, e := url.Parse(origin)
	if err != nil || e != nil || u.Host == "" || u.Scheme != "https" {
		return googleConfig{}
	}
	return googleConfig{issuer: issuer, email: a.Email, origin: u.Scheme + "://" + u.Host, key: key, client: &http.Client{Timeout: 8 * time.Second}}
}

const oauth = "https://oauth2.googleapis.com/token"
const walletRoot = "https://walletobjects.googleapis.com/walletobjects/v1/"

func (g googleConfig) authorize(ctx context.Context) (string, error) {
	now := time.Now()
	assertion, e := jwt.NewWithClaims(jwt.SigningMethodRS256, jwt.MapClaims{"iss": g.email, "aud": oauth, "scope": "https://www.googleapis.com/auth/wallet_object.issuer", "iat": now.Unix(), "exp": now.Add(time.Hour).Unix()}).SignedString(g.key)
	if e != nil {
		return "", e
	}
	form := url.Values{"assertion": {assertion}, "grant_type": {"urn:ietf:params:oauth:grant-type:jwt-bearer"}}
	req, e := http.NewRequestWithContext(ctx, "POST", oauth, strings.NewReader(form.Encode()))
	if e != nil {
		return "", e
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, e := g.client.Do(req)
	if e != nil {
		return "", e
	}
	defer res.Body.Close()
	var access struct {
		Token string `json:"access_token"`
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 32768)).Decode(&access) != nil || access.Token == "" {
		return "", errors.New("wallet authorization failed")
	}
	return access.Token, nil
}
func (g googleConfig) upsert(ctx context.Context, token, resource string, doc fields) error {
	raw, e := json.Marshal(doc)
	if e != nil {
		return e
	}
	for _, method := range []string{"POST", "PATCH"} {
		endpoint := walletRoot + resource
		if method == "PATCH" {
			endpoint += "/" + url.PathEscape(doc["id"].(string))
		}
		req, e := http.NewRequestWithContext(ctx, method, endpoint, bytes.NewReader(raw))
		if e != nil {
			return e
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		response, e := g.client.Do(req)
		if e != nil {
			return e
		}
		io.Copy(io.Discard, io.LimitReader(response.Body, 65536))
		response.Body.Close()
		if response.StatusCode/100 == 2 {
			return nil
		}
		if response.StatusCode != 409 {
			break
		}
	}
	return errors.New("pass update failed")
}

func localized(value string) fields {
	return fields{"defaultValue": fields{"language": "ro", "value": value}}
}
func (g googleConfig) projection(p pass) (fields, fields) {
	// All tiers and sessions of the same event share this class. Only the
	// individual object carries the narrower admission window.
	classID := g.issuer + ".event_" + p.Event
	class := fields{"id": classID, "issuerName": "SPOTTR", "reviewStatus": "UNDER_REVIEW", "eventName": localized(p.Title),
		"venue":    fields{"name": localized(p.Venue), "address": localized(p.Venue)},
		"dateTime": fields{"start": p.Start.Format(time.RFC3339), "doorsOpen": p.Doors.Format(time.RFC3339)}}
	object := fields{"id": g.issuer + ".ticket_" + p.Serial, "classId": classID, "ticketType": localized(p.Tier),
		"hexBackgroundColor": "#141417", "state": "INACTIVE", "barcode": nil}
	if p.Active {
		object["state"] = "ACTIVE"
		object["validTimeInterval"] = fields{"start": fields{"date": p.Open.Format(time.RFC3339)}, "end": fields{"date": p.Close.Format(time.RFC3339)}}
		object["barcode"] = fields{"type": "QR_CODE", "value": p.QR, "alternateText": p.Code}
	}
	return class, object
}

// A scan, refund or transfer may have produced and already delivered a newer
// revision during a provider write. Repair the latest state even if the caller
// disconnected or the result of the older provider request is uncertain.
func (s *Service) deliverGoogle(ctx context.Context, p pass) (string, error) {
	link, deliveryErr := s.google.issue(ctx, p)
	finish, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	var current bool
	err := s.db.QueryRow(finish, `WITH repair AS (
	  UPDATE ticket_wallet_passes SET next_attempt=clock_timestamp(), attempts=0
	  WHERE serial=$1 AND revision<>$2 RETURNING serial)
	  SELECT NOT EXISTS(SELECT FROM repair)
	    AND EXISTS(SELECT FROM ticket_wallet_passes WHERE serial=$1 AND revision=$2)`, p.Serial, p.Revision).Scan(&current)
	if err != nil {
		return "", err
	}
	if !current {
		return "", errors.New("wallet revision changed")
	}
	return link, deliveryErr
}

func (g googleConfig) issue(ctx context.Context, p pass) (string, error) {
	if g.key == nil {
		return "", errors.New("disabled")
	}
	token, e := g.authorize(ctx)
	if e != nil {
		return "", e
	}
	class, object := g.projection(p)
	if p.Active {
		if e = g.upsert(ctx, token, "eventTicketClass", class); e != nil {
			return "", e
		}
	}
	if e = g.upsert(ctx, token, "eventTicketObject", object); e != nil {
		return "", e
	}
	if !p.Active {
		return "", nil
	}
	now := time.Now()
	// Reference the existing object. Keep the ticket credential out of URLs.
	claims := jwt.MapClaims{"iss": g.email, "aud": "google", "typ": "savetowallet", "iat": now.Unix(), "exp": now.Add(5 * time.Minute).Unix(), "origins": []string{g.origin},
		"payload": fields{"eventTicketObjects": []fields{{"id": object["id"]}}}}
	signed, e := jwt.NewWithClaims(jwt.SigningMethodRS256, claims).SignedString(g.key)
	if e != nil {
		return "", e
	}
	return "https://pay.google.com/gp/v/save/" + signed, nil
}

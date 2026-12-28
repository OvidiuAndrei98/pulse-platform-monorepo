package ticketwallet

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func synthetic(t *testing.T) (appleConfig, *rsa.PrivateKey) {
	t.Helper()
	bin, e := exec.LookPath("openssl")
	if e != nil {
		t.Skip("OpenSSL is required for the local detached signature test")
	}
	root := t.TempDir()
	write := func(name, kind string, der []byte) string {
		path := filepath.Join(root, name)
		if e := os.WriteFile(path, pem.EncodeToMemory(&pem.Block{Type: kind, Bytes: der}), 0600); e != nil {
			t.Fatal(e)
		}
		return path
	}
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	leafKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Test only"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	caDER, err := x509.CreateCertificate(rand.Reader, ca, ca, key.Public(), key)
	if err != nil {
		t.Fatal(err)
	}
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{OrganizationalUnit: []string{"TEST"}, ExtraNames: []pkix.AttributeTypeAndValue{{Type: asn1.ObjectIdentifier{0, 9, 2342, 19200300, 100, 1, 1}, Value: "pass.test.spottr"}}}, NotBefore: ca.NotBefore, NotAfter: ca.NotAfter, KeyUsage: x509.KeyUsageDigitalSignature}
	der, err := x509.CreateCertificate(rand.Reader, leaf, ca, leafKey.Public(), key)
	if err != nil {
		t.Fatal(err)
	}
	return appleConfig{OpenSSL: bin, Team: "TEST", PassType: "pass.test.spottr", Secret: strings.Repeat("x", 32), Base: "https://test.invalid/api/v1",
		Cert: write("cert.pem", "CERTIFICATE", der), Key: write("key.pem", "RSA PRIVATE KEY", x509.MarshalPKCS1PrivateKey(leafKey)), WWDR: write("ca.pem", "CERTIFICATE", caDER)}, leafKey
}
func fixture() pass {
	now := time.Now()
	return pass{Serial: "local", Title: "After Dark · TEST", Code: "TEST ONLY", Venue: "Poarta A", Tier: "General", Event: "test", QR: "SPOTTR:CAMERA:TEST", Doors: now, Open: now, Start: now.Add(time.Hour), Close: now.Add(4 * time.Hour), Active: true}
}

func TestSignedPackage(t *testing.T) {
	c, _ := synthetic(t)
	if c.valid(time.Now().Add(2*time.Hour)) || len((&Service{}).Providers()) != 0 {
		t.Fatal("unconfigured or expired identity")
	}
	p := fixture()
	buf, e := c.sign(context.Background(), p)
	if e != nil {
		t.Fatal(e)
	}
	z, e := zip.NewReader(bytes.NewReader(buf), int64(len(buf)))
	if e != nil {
		t.Fatal(e)
	}
	entries := map[string][]byte{}
	for _, f := range z.File {
		r, e := f.Open()
		if e != nil {
			t.Fatal(e)
		}
		entries[f.Name], e = io.ReadAll(r)
		r.Close()
		if e != nil {
			t.Fatal(e)
		}
	}
	var manifest map[string]string
	if json.Unmarshal(entries["manifest.json"], &manifest) != nil || len(manifest) != len(entries)-2 || len(entries["icon@3x.png"]) == 0 || len(entries["ro.lproj/pass.strings"]) == 0 {
		t.Fatal("invalid contents")
	}
	for name, digest := range manifest {
		d := sha1.Sum(entries[name])
		if hex.EncodeToString(d[:]) != digest {
			t.Fatal(name)
		}
	}
	path := filepath.Join(t.TempDir(), "manifest.json")
	if e := os.WriteFile(path, entries["manifest.json"], 0600); e != nil {
		t.Fatal(e)
	}
	cmd := exec.Command(c.OpenSSL, "smime", "-verify", "-binary", "-inform", "DER", "-content", path, "-CAfile", c.WWDR)
	cmd.Stdin = bytes.NewReader(entries["signature"])
	if e = cmd.Run(); e != nil {
		t.Fatal("invalid detached signature", e)
	}
	before := entries["pass.json"]
	p.Open = p.Open.Add(15 * time.Minute)
	changed, _ := c.files(p)
	if bytes.Equal(before, changed["pass.json"]) {
		t.Fatal("time unchanged")
	}
	p.Active = false
	invalid, _ := c.files(p)
	if bytes.Contains(invalid["pass.json"], []byte(p.QR)) || !bytes.Contains(invalid["pass.json"], []byte(`"voided":true`)) {
		t.Fatal("old holder credential exposed")
	}
	previous := c.token("update", p.Serial)
	renewed, _ := synthetic(t)
	if c.Cert == renewed.Cert || previous != renewed.token("update", p.Serial) || previous == renewed.token("update", "transfer") {
		t.Fatal("rotation scope")
	}
	if _, err := renewed.sign(context.Background(), p); err != nil {
		t.Fatal(err)
	}
}

type transport func(*http.Request) (*http.Response, error)

func (rt transport) RoundTrip(r *http.Request) (*http.Response, error) { return rt(r) }
func TestGoogleSave(t *testing.T) {
	key, e := rsa.GenerateKey(rand.Reader, 2048)
	if e != nil {
		t.Fatal(e)
	}
	p := fixture()
	updates := 0
	g := googleConfig{issuer: "123", email: "billing@example.invalid", key: key, origin: "https://test.invalid", client: &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		status, body := 200, "{}"
		if r.URL.String() == oauth {
			body = `{"access_token":"synthetic"}`
		} else {
			if r.Header.Get("Authorization") != "Bearer synthetic" {
				t.Fatal("authorization")
			}
			if r.Method == "POST" {
				status = 409
			} else {
				updates++
			}
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}}
	for range 2 {
		url, e := g.issue(context.Background(), p)
		if e != nil {
			t.Fatal(e)
		}
		tok, e := jwt.Parse(strings.TrimPrefix(url, "https://pay.google.com/gp/v/save/"), func(*jwt.Token) (any, error) { return key.Public(), nil }, jwt.WithAudience("google"), jwt.WithValidMethods([]string{"RS256"}))
		if e != nil || !tok.Valid {
			t.Fatal("save signature")
		}
		raw, _ := json.Marshal(tok.Claims)
		if bytes.Contains(raw, []byte(p.QR)) || !bytes.Contains(raw, []byte("123.ticket_local")) {
			t.Fatal("wrong credential reference")
		}
	}
	p.Active = false
	if url, e := g.issue(context.Background(), p); url != "" || e != nil || updates != 5 {
		t.Fatal("deactivation")
	}
}

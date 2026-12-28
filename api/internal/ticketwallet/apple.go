package ticketwallet

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha1" // Apple's pass manifest format mandates SHA-1.
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"image"
	"image/png"
	"os"
	"os/exec"
	"sort"
	"strings"
	"time"
)

//go:embed spottr.png
var logo []byte

type appleConfig struct {
	Cert, Key, WWDR, Team, PassType, OpenSSL, Base, Secret string
}

func (c appleConfig) valid(now time.Time) bool {
	if c.OpenSSL == "" || c.Team == "" || !strings.HasPrefix(c.PassType, "pass.") || len(c.Secret) < 32 || !strings.HasPrefix(c.Base, "https://") {
		return false
	}
	cert, e := tls.LoadX509KeyPair(c.Cert, c.Key)
	if e != nil {
		return false
	}
	leaf, e := x509.ParseCertificate(cert.Certificate[0])
	if e != nil || now.Before(leaf.NotBefore) || !now.Before(leaf.NotAfter) {
		return false
	}
	chain, e := os.ReadFile(c.WWDR)
	if e != nil {
		return false
	}
	block, _ := pem.Decode(chain)
	if block == nil {
		return false
	}
	ca, e := x509.ParseCertificate(block.Bytes)
	if e != nil || now.Before(ca.NotBefore) || !now.Before(ca.NotAfter) || leaf.CheckSignatureFrom(ca) != nil {
		return false
	}
	for _, a := range leaf.Subject.Names {
		if a.Type.String() == "0.9.2342.19200300.100.1.1" && a.Value == c.PassType {
			for _, team := range leaf.Subject.OrganizationalUnit {
				if team == c.Team {
					return true
				}
			}
		}
	}
	return false
}

func artwork(size int) ([]byte, error) {
	src, err := png.Decode(bytes.NewReader(logo))
	if err != nil {
		return nil, err
	}
	out := image.NewRGBA(image.Rect(0, 0, size, size))
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			out.Set(x, y, src.At(x*src.Bounds().Dx()/size, y*src.Bounds().Dy()/size))
		}
	}
	var buf bytes.Buffer
	err = png.Encode(&buf, out)
	return buf.Bytes(), err
}
func dateField(key string, t time.Time) fields {
	return fields{"key": key, "label": key, "value": t.UTC().Format(time.RFC3339), "dateStyle": "PKDateStyleShort", "timeStyle": "PKDateStyleShort"}
}

func (c appleConfig) files(p pass) (map[string][]byte, error) {
	payload := fields{
		"formatVersion": 1, "passTypeIdentifier": c.PassType, "teamIdentifier": c.Team,
		"serialNumber": p.Serial, "organizationName": "SPOTTR", "description": "Event ticket",
		"webServiceURL": c.Base + "/wallet/apple", "authenticationToken": c.token("update", p.Serial),
		"backgroundColor": "rgb(20,20,23)", "foregroundColor": "rgb(255,255,255)", "labelColor": "rgb(255,80,124)",
		"logoText": "SPOTTR", "voided": !p.Active, "expirationDate": p.Close.UTC().Format(time.RFC3339),
		"relevantDate": p.Open.UTC().Format(time.RFC3339),
		"eventTicket": fields{
			"primaryFields":   []fields{{"key": "event", "label": "EVENT", "value": p.Title}},
			"secondaryFields": []fields{{"key": "venue", "label": "VENUE", "value": p.Venue}, {"key": "tier", "label": "TICKET", "value": p.Tier}},
			"auxiliaryFields": []fields{dateField("DOORS", p.Open), dateField("LAST ENTRY", p.Close)},
			"backFields":      []fields{dateField("START", p.Start)},
		},
	}
	if p.Active {
		payload["barcodes"] = []fields{{"format": "PKBarcodeFormatQR", "message": p.QR, "messageEncoding": "iso-8859-1", "altText": p.Code}}
	}
	raw, e := json.Marshal(payload)
	if e != nil {
		return nil, e
	}
	files := map[string][]byte{"pass.json": raw,
		"ro.lproj/pass.strings": []byte(`"EVENT" = "EVENIMENT";
"VENUE" = "LOCAȚIE";
"TICKET" = "BILET";
"DOORS" = "ACCES";
"LAST ENTRY" = "ULTIMA INTRARE";
"START" = "ÎNCEPUT";
"Event ticket" = "Bilet de acces";`),
		"en.lproj/pass.strings": []byte(`"EVENT" = "EVENT";
"VENUE" = "VENUE";
"TICKET" = "TICKET";
"DOORS" = "DOORS";
"LAST ENTRY" = "LAST ENTRY";
"START" = "START";
"Event ticket" = "Event ticket";`)}
	for i, suffix := range []string{"", "@2x", "@3x"} {
		icon, err := artwork(29 * (i + 1))
		if err != nil {
			return nil, err
		}
		files["icon"+suffix+".png"] = icon
		mark, err := artwork(50 * (i + 1))
		if err != nil {
			return nil, err
		}
		files["logo"+suffix+".png"] = mark
	}
	manifest := map[string]string{}
	for name, data := range files {
		sum := sha1.Sum(data)
		manifest[name] = hex.EncodeToString(sum[:])
	}
	files["manifest.json"], e = json.Marshal(manifest)
	return files, e
}

func (c appleConfig) sign(ctx context.Context, p pass) ([]byte, error) {
	if !c.valid(time.Now()) {
		return nil, errors.New("wallet signing identity unavailable")
	}
	files, e := c.files(p)
	if e != nil {
		return nil, e
	}
	// No shell, temp files, secret arguments or provider stderr in diagnostics.
	cmd := exec.CommandContext(ctx, c.OpenSSL, "smime", "-binary", "-sign", "-outform", "DER", "-signer", c.Cert, "-inkey", c.Key, "-certfile", c.WWDR, "-md", "sha256")
	cmd.Stdin = bytes.NewReader(files["manifest.json"])
	files["signature"], e = cmd.Output()
	if e != nil || len(files["signature"]) == 0 {
		return nil, errors.New("wallet signing failed")
	}
	names := make([]string, 0, len(files))
	for k := range files {
		names = append(names, k)
	}
	sort.Strings(names)
	var result bytes.Buffer
	z := zip.NewWriter(&result)
	for _, k := range names {
		w, err := z.Create(k)
		if err != nil {
			return nil, err
		}
		if _, err = w.Write(files[k]); err != nil {
			return nil, err
		}
	}
	if e = z.Close(); e != nil {
		return nil, e
	}
	return result.Bytes(), nil
}

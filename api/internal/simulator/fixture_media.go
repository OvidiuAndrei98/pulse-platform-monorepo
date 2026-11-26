package simulator

import (
	"bytes"
	"context"
	"fmt"
	"github.com/go-chi/chi/v5"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"strings"
	"sync"
)

// Explicit local test image fixtures, not a simulated successful S3 upload.
// Real ownership/asset registry validation remains enabled in event handlers.
func (s *Server) fixtureImage(ctx context.Context, a *Actor) (string, error) {
	key := "events/" + a.ID + "/" + strings.ReplaceAll(a.ID, "-", "") + ".png"
	_, err := s.Pool.Exec(ctx, `INSERT INTO event_banner_assets(owner_id,s3_key,status) VALUES($1,$2,'ready') ON CONFLICT(s3_key) DO NOTHING`, a.ID, key)
	return s.PublicAPIURL + "/api/v1/media/" + key, err
}

var fixturePNG struct {
	once sync.Once
	data []byte
}

func (s *Server) fixtureMedia(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "*")
	parts := strings.Split(key, "/")
	if len(parts) != 3 || (parts[0] != "events" && parts[0] != "organizer-updates") || len(parts[1]) != 36 || parts[2] != strings.ReplaceAll(parts[1], "-", "")+".png" {
		http.NotFound(w, r)
		return
	}
	var exists bool
	err := s.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM event_banner_assets a JOIN users u ON u.id=a.owner_id WHERE a.owner_id::text=$1 AND a.s3_key=$2 AND a.status='ready' AND u.is_active)`, parts[1], "events/"+parts[1]+"/"+parts[2]).Scan(&exists)
	if err != nil || !exists {
		http.NotFound(w, r)
		return
	}
	fixturePNG.once.Do(func() {
		img := image.NewRGBA(image.Rect(0, 0, 640, 400))
		for y := 0; y < 400; y++ {
			for x := 0; x < 640; x++ {
				img.SetRGBA(x, y, color.RGBA{uint8(35 + (x * 140 / 640)), uint8(12 + y*22/400), uint8(50 + y*80/400), 255})
			}
		}
		var buf bytes.Buffer
		if png.Encode(&buf, img) == nil {
			fixturePNG.data = buf.Bytes()
		}
	})
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "public,max-age=60")
	w.Header().Set("Content-Length", fmt.Sprint(len(fixturePNG.data)))
	_, _ = w.Write(fixturePNG.data)
}

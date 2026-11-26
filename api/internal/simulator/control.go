package simulator

import (
	"crypto/hmac"
	"embed"
	"encoding/json"
	"io"
	"io/fs"
	"net/http"
	"strings"
	"time"
)

//go:embed web/*
var consoleFiles embed.FS

func (s *Server) controlRoutes() http.Handler {
	files, _ := fs.Sub(consoleFiles, "web")
	assets := http.FileServer(http.FS(files))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'")
		if r.Host != s.ControlAddress && r.Host != "localhost:"+apiPort(s.ControlAddress) {
			http.Error(w, "Invalid console host", 403)
			return
		}
		if r.URL.Path == "/unlock" && r.Method == "GET" {
			if !hmac.Equal([]byte(r.URL.Query().Get("token")), []byte(s.ControlToken)) {
				http.Error(w, "Invalid console capability", 403)
				return
			}
			http.SetCookie(w, &http.Cookie{Name: "spottr_simulator", Value: s.ControlToken, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if cookie, err := r.Cookie("spottr_simulator"); err == nil && token == "" {
			token = cookie.Value
		}
		if !hmac.Equal([]byte(token), []byte(s.ControlToken)) {
			http.Error(w, "Open the private console link from the simulator session file. See docs/simulator/README.md.", 401)
			return
		}
		if r.Method != "GET" {
			origin := r.Header.Get("Origin")
			if origin != "" && origin != "http://"+s.ControlAddress && origin != "http://localhost:"+apiPort(s.ControlAddress) {
				http.Error(w, "Cross-origin control blocked", 403)
				return
			}
			if r.Method != "POST" {
				http.Error(w, "POST required", 405)
				return
			}
		}
		s.mu.Lock()
		run := s.current
		s.mu.Unlock()
		if run != nil && (r.URL.Path == "/control/status" || r.URL.Path == "/control/report") {
			if err := s.refreshLiveCounts(r.Context(), run); err != nil {
				http.Error(w, "Rezultatele curente nu au putut fi citite. Încearcă din nou.", http.StatusServiceUnavailable)
				return
			}
		}
		switch r.URL.Path {
		case "/control/presets":
			out := map[string]Config{}
			for name := range presets {
				out[name] = DefaultConfig(name)
			}
			jsonResponse(w, 200, out)
		case "/control/status":
			if run == nil {
				jsonResponse(w, 200, map[string]any{"environment": EnvironmentMarker, "apiURL": s.PublicAPIURL + "/api/v1", "state": "IDLE"})
				return
			}
			jsonResponse(w, 200, map[string]any{"environment": EnvironmentMarker, "apiURL": s.PublicAPIURL + "/api/v1", "report": run.Snapshot(), "manifest": run.Manifest})
		case "/control/report":
			if run == nil {
				http.Error(w, "No current run", 404)
				return
			}
			w.Header().Set("Content-Disposition", "attachment; filename=spottr-simulation-"+run.Manifest.RunID+".json")
			jsonResponse(w, 200, run.Snapshot())
		case "/control/credentials":
			if run == nil {
				http.Error(w, "Prepare first", 409)
				return
			}
			jsonResponse(w, 200, map[string]any{"runId": run.Manifest.RunID, "available": run.password != "", "operator": run.Manifest.Operator, "organizer": run.Manifest.Organizer, "organizers": run.Manifest.organizers(), "admin": run.Manifest.Admin, "validators": run.Manifest.Validators, "password": run.password})
		case "/control/camera-qr":
			if run == nil {
				http.Error(w, "No current run", 409)
				return
			}
			run.mu.Lock()
			hash := run.cameraHash
			run.mu.Unlock()
			if hash == "" {
				http.Error(w, "Prepare the dedicated camera ticket first", 409)
				return
			}
			image, err := s.Engine.CameraTicket(r.Context(), run)
			if err != nil {
				http.Error(w, "Camera ticket unavailable", 503)
				return
			}
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(image)
		default:
			if strings.HasPrefix(r.URL.Path, "/control/") {
				if r.Method != "POST" {
					http.Error(w, "POST required", 405)
					return
				}
				err := error(nil)
				switch r.URL.Path {
				case "/control/prepare":
					var raw map[string]json.RawMessage
					if !decodeControl(w, r, &raw) {
						return
					}
					preset := "party"
					if value := raw["preset"]; value != nil {
						_ = json.Unmarshal(value, &preset)
					}
					config := DefaultConfig(preset)
					data, _ := json.Marshal(raw)
					decoder := json.NewDecoder(strings.NewReader(string(data)))
					decoder.DisallowUnknownFields()
					if decoder.Decode(&config) != nil {
						http.Error(w, "Invalid configuration fields", 400)
						return
					}
					_, err = s.Prepare(r.Context(), config)
				case "/control/start":
					var request struct {
						Owner string `json:"owner"`
					}
					if !decodeControl(w, r, &request) {
						return
					}
					err = s.Start(request.Owner != "cli")
				case "/control/stop":
					err = s.Stop()
				case "/control/cleanup":
					err = s.Cleanup(r.Context())
				case "/control/heartbeat":
					if run != nil {
						run.mu.Lock()
						run.heartbeat = time.Now()
						run.mu.Unlock()
					}
				case "/control/camera":
					if run == nil {
						http.Error(w, "Prepare first", 409)
						return
					}
					_, err = s.Engine.CameraTicket(r.Context(), run)
				case "/control/pause":
					if run == nil || run.Snapshot().State != "RUNNING" {
						http.Error(w, "Pause applies only to interactive decisions, not time or stock", 409)
						return
					}
					run.mu.Lock()
					run.paused = !run.paused
					run.mu.Unlock()
				case "/control/command":
					var input struct {
						Action string `json:"action"`
					}
					if !decodeControl(w, r, &input) {
						return
					}
					if run == nil {
						http.Error(w, "Prepare first", 409)
						return
					}
					err = run.queueCommand(input.Action)
				case "/control/advance-night":
					if run == nil || run.Config.Preset != "interactive" {
						http.Error(w, "No interactive outing", 409)
						return
					}
					run.mu.Lock()
					run.advance = true
					run.mu.Unlock()
				case "/control/incident":
					var input struct {
						Incident string `json:"incident"`
					}
					if !decodeControl(w, r, &input) {
						return
					}
					if !incidents[input.Incident] || run == nil {
						http.Error(w, "Unknown incident or no run", 400)
						return
					}
					s.injectIncident(run, input.Incident)
					run.log("injected-incident", input.Incident)
				case "/control/mark":
					if run == nil {
						http.Error(w, "No run", 409)
						return
					}
					run.log("operator-marker", "Observed on device; not automatically diagnosed")
					run.problem("operator-marker")
				default:
					http.NotFound(w, r)
					return
				}
				if err != nil {
					http.Error(w, err.Error(), 409)
					return
				}
				jsonResponse(w, 200, map[string]bool{"ok": true})
				return
			}
			assets.ServeHTTP(w, r)
		}
	})
}
func decodeControl(w http.ResponseWriter, r *http.Request, target any) bool {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	decoder.DisallowUnknownFields()
	if decoder.Decode(target) != nil {
		http.Error(w, "Invalid request", 400)
		return false
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		http.Error(w, "Only one JSON object is accepted", 400)
		return false
	}
	return true
}

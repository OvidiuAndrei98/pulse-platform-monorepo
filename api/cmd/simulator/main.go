// The simulator is a separate executable. Neither cmd/local nor cmd/lambda
// imports it, so its console, fixtures and fake provider cannot ship in the API.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"pulse-api/internal/simulator"
	"strings"
	"time"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
func run() error {
	action := "serve"
	if len(os.Args) > 1 && !strings.HasPrefix(os.Args[1], "-") {
		action = os.Args[1]
		os.Args = append(os.Args[:1], os.Args[2:]...)
	}
	flags := flag.NewFlagSet("simulator", flag.ContinueOnError)
	dir := flags.String("state-dir", ".tmp/night-simulator", "private local state and reports")
	dbFile := flags.String("database-file", ".tmp/night-simulator/database.json", "dedicated local PostgreSQL configuration")
	api := flags.String("api-listen", "127.0.0.1:8091", "API bind; use 0.0.0.0:8091 explicitly for a LAN iPhone")
	control := flags.String("control-listen", "127.0.0.1:8090", "loopback-only console")
	public := flags.String("api-public-url", "http://127.0.0.1:8091", "local/private API origin reachable by tester")
	appURL := flags.String("app-url", "http://localhost:8083", "test web app return origin")
	preset := flags.String("preset", "party", "scenario preset")
	people := flags.Int("people", 0, "participant override")
	concurrency := flags.Int("concurrency", 0, "simultaneously active participant override")
	configFile := flags.String("config", "", "JSON config, same schema as console")
	if err := flags.Parse(os.Args[1:]); err != nil {
		return err
	}
	if action == "serve" {
		var database struct {
			URL string `json:"url"`
		}
		data, err := os.ReadFile(*dbFile)
		if err != nil {
			return errors.New("dedicated database file missing; use task simulator first")
		}
		if json.Unmarshal(data, &database) != nil {
			return errors.New("invalid dedicated database file")
		}
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
		defer cancel()
		server, err := simulator.NewServer(ctx, database.URL, "internal/database/migrations", *api, *control, *public, *appURL, *dir)
		if err != nil {
			return err
		}
		defer server.Close()
		fmt.Printf("SPOTTR isolated simulator: console http://%s, API %s/api/v1\nOpen the private link with task simulator:open. No production credentials are used.\n", *control, *public)
		return server.Serve(ctx)
	}
	var session struct {
		URL   string `json:"controlURL"`
		Token string `json:"token"`
	}
	data, err := os.ReadFile(filepath.Join(*dir, "session.json"))
	if err != nil {
		return errors.New("simulator is not started; run task simulator")
	}
	if json.Unmarshal(data, &session) != nil || session.Token == "" {
		return errors.New("invalid local console session")
	}
	client := &http.Client{Timeout: 90 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	call := func(path string, body any) ([]byte, error) {
		var request *http.Request
		var err error
		if body == nil {
			request, err = http.NewRequest("GET", session.URL+"/control/"+path, nil)
		} else {
			payload, _ := json.Marshal(body)
			request, err = http.NewRequest("POST", session.URL+"/control/"+path, bytes.NewReader(payload))
		}
		if err != nil {
			return nil, err
		}
		request.Header.Set("Authorization", "Bearer "+session.Token)
		request.Header.Set("Content-Type", "application/json")
		response, err := client.Do(request)
		if err != nil {
			return nil, errors.New("local simulator console unavailable")
		}
		defer response.Body.Close()
		result, _ := io.ReadAll(io.LimitReader(response.Body, 4<<20))
		if response.StatusCode >= 300 {
			return nil, fmt.Errorf("console HTTP %d: %s", response.StatusCode, result)
		}
		return result, nil
	}
	config := simulator.DefaultConfig(*preset)
	if *configFile != "" {
		body, err := os.ReadFile(*configFile)
		if err != nil {
			return err
		}
		decoder := json.NewDecoder(bytes.NewReader(body))
		decoder.DisallowUnknownFields()
		if err = decoder.Decode(&config); err != nil {
			return err
		}
	}
	if *people > 0 {
		config.People = *people
		config.Capacity = *people
	}
	if *concurrency > 0 {
		config.Concurrency = *concurrency
	}
	switch action {
	case "run", "prepare":
		if err = config.Validate(); err != nil {
			return err
		}
		if _, err = call("prepare", config); err != nil {
			return err
		}
		if action == "prepare" {
			fmt.Println("Prepared isolated fixture. Open the private console for temporary test credentials.")
			return nil
		}
		if _, err = call("start", map[string]string{"owner": "cli"}); err != nil {
			return err
		}
		interrupt := make(chan os.Signal, 1)
		signal.Notify(interrupt, os.Interrupt)
		defer signal.Stop(interrupt)
		for {
			select {
			case <-interrupt:
				_, _ = call("stop", map[string]any{})
				return errors.New("run interrupted; report remains available")
			case <-time.After(time.Second):
			}
			body, err := call("status", nil)
			if err != nil {
				return err
			}
			var status struct {
				Report struct {
					State    string `json:"state"`
					People   int    `json:"completedActors"`
					Requests int    `json:"httpRequests"`
					RunID    string `json:"runId"`
				} `json:"report"`
			}
			if json.Unmarshal(body, &status) != nil {
				return errors.New("invalid console status")
			}
			if status.Report.State != "RUNNING" {
				fmt.Printf("%s · %d participants completed · %d HTTP requests · run %s\n", status.Report.State, status.Report.People, status.Report.Requests, status.Report.RunID)
				if status.Report.State != "PASS" {
					return errors.New("run did not pass; inspect its report")
				}
				return nil
			}
		}
	case "status", "report":
		body, err := call(action, nil)
		if err != nil {
			return err
		}
		fmt.Println(string(body))
		return nil
	case "start", "stop", "cleanup", "mark":
		_, err := call(action, map[string]string{"owner": "cli"})
		return err
	default:
		return errors.New("commands: serve, prepare, start, run, status, report, stop, mark, cleanup")
	}
}

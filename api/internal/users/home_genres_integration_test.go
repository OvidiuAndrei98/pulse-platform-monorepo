package users

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	db "pulse-api/db/generated"
	"pulse-api/internal/auth"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestHomeGenresPersistence(t *testing.T) {
	dsn := os.Getenv("ISOLATION_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires a migrated, disposable PostgreSQL database")
	}
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil || config.ConnConfig.Host != "127.0.0.1" {
		t.Fatal("requires a local PostgreSQL test database")
	}
	ctx := t.Context()
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	createUser := func() string {
		t.Helper()
		name := "genres-" + randomTestID(t)
		var id string
		err := pool.QueryRow(ctx, `INSERT INTO users (username,email,password_hash,role,is_active)
			VALUES ($1,$2,'test','user',true) RETURNING id::text`, name, name+"@example.invalid").Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if _, err := pool.Exec(context.Background(), "DELETE FROM users WHERE id=$1::uuid", id); err != nil {
				t.Error(err)
			}
		})
		return id
	}
	account, other := createUser(), createUser()
	handler := NewHandler(db.New(pool), pool)
	request := func(user, method, body string, status int) homeGenrePreferences {
		t.Helper()
		recorder := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v1/users/me/home-genres", strings.NewReader(body))
		if user != "" {
			req = req.WithContext(context.WithValue(req.Context(), auth.UserIDKey, user))
		}
		if method == http.MethodPut {
			handler.HandleSaveHomeGenres(recorder, req)
		} else {
			handler.HandleGetHomeGenres(recorder, req)
		}
		if recorder.Code != status {
			t.Fatalf("%s got %d: %s", method, recorder.Code, recorder.Body.String())
		}
		var preferences homeGenrePreferences
		if status == http.StatusOK {
			if err := json.Unmarshal(recorder.Body.Bytes(), &preferences); err != nil {
				t.Fatal(err)
			}
		}
		return preferences
	}
	check := func(actual homeGenrePreferences, genres []string, large string, customized bool) {
		t.Helper()
		if !slices.Equal(actual.Genres, genres) || actual.Customized != customized ||
			(large == "" && actual.LargeGenreID != nil) || (large != "" && (actual.LargeGenreID == nil || *actual.LargeGenreID != large)) {
			t.Fatalf("unexpected preferences: %+v", actual)
		}
	}

	request("", http.MethodPut, `{"genres":["POP","HOUSE"],"customized":true}`, http.StatusUnauthorized)
	check(request(account, http.MethodGet, "", http.StatusOK), nil, "", false)
	four := []string{"HOUSE", "JAZZ", "TECHNO", "POP"}
	check(request(account, http.MethodPut, `{"genres":["HOUSE","JAZZ","TECHNO","POP"]}`, http.StatusOK), four, "", false)
	for _, invalid := range []string{
		`{"genres":["POP"]}`, `{"genres":["HOUSE","HOUSE"]}`, `{"genres":["FESTIVAL","HOUSE"]}`,
		`{"genres":["JAZZ","POP"],"largeGenreId":"HOUSE","customized":true}`,
	} {
		request(account, http.MethodPut, invalid, http.StatusBadRequest)
	}
	check(request(account, http.MethodGet, "", http.StatusOK), four, "", false)
	three := []string{"JAZZ", "POP", "HOUSE"}
	check(request(account, http.MethodPut, `{"genres":["JAZZ","POP","HOUSE"],"largeGenreId":null,"customized":true}`, http.StatusOK), three, "POP", true)
	two := []string{"HOUSE", "JAZZ"}
	check(request(account, http.MethodPut, `{"genres":["HOUSE","JAZZ"],"largeGenreId":"JAZZ","customized":true}`, http.StatusOK), two, "JAZZ", true)
	check(request(account, http.MethodPut, `{"genres":["HOUSE","JAZZ","TECHNO","POP"]}`, http.StatusOK), four, "JAZZ", true)
	check(request(account, http.MethodGet, "", http.StatusOK), four, "JAZZ", true)
	check(request(other, http.MethodGet, "", http.StatusOK), nil, "", false)
}

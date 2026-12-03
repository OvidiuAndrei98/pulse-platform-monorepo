package users

import (
	"errors"
	"net/http"
	"slices"

	db "pulse-api/db/generated"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// The music subset of event categories used by Discover. General event types
// such as CONCERT or FESTIVAL are not music genres.
var homeMusicGenres = []string{
	"TECHNO", "HOUSE", "TRANCE", "HARDSTYLE", "DRUM & BASS",
	"HIP-HOP", "POP", "ROCK", "INDIE", "JAZZ",
}

type homeGenrePreferences struct {
	Genres       []string `json:"genres"`
	LargeGenreID *string  `json:"largeGenreId"`
	Customized   bool     `json:"customized"`
}

func validHomeGenres(genres, available []string) bool {
	if len(genres) < 2 || len(genres) > 4 {
		return false
	}
	for i, genre := range genres {
		if !slices.Contains(available, genre) || slices.Contains(genres[:i], genre) {
			return false
		}
	}
	return true
}

func (h *Handler) HandleGetHomeGenres(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	id, ok := preferenceUserID(r)
	if !ok {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}
	preferences, err := h.Queries.GetHomeGenres(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		preferences.Genres = []string{}
	} else if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Preferintele nu au putut fi incarcate")
		return
	}
	respondHomeGenres(w, preferences.Genres, preferences.LargeGenreID, preferences.Customized)
}

func (h *Handler) HandleSaveHomeGenres(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	id, ok := preferenceUserID(r)
	if !ok {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}
	var body struct {
		Genres       []string `json:"genres"`
		LargeGenreID *string  `json:"largeGenreId"`
		Customized   *bool    `json:"customized"`
	}
	if !router.DecodeJSON(w, r, &body, 1024) {
		return
	}
	if !validHomeGenres(body.Genres, homeMusicGenres) ||
		(body.LargeGenreID != nil && !slices.Contains(body.Genres, *body.LargeGenreID)) ||
		(body.Customized != nil && !*body.Customized) {
		router.RespondWithError(w, http.StatusBadRequest, "INVALID_HOME_GENRES")
		return
	}
	params := db.SaveHomeGenresParams{UserID: id, Genres: body.Genres, Customized: body.Customized != nil}
	if body.LargeGenreID != nil {
		params.LargeGenreID = pgtype.Text{String: *body.LargeGenreID, Valid: true}
	}
	stored, err := h.Queries.SaveHomeGenres(r.Context(), params)
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Preferintele nu au putut fi salvate")
		return
	}
	respondHomeGenres(w, stored.Genres, stored.LargeGenreID, stored.Customized)
}

func respondHomeGenres(w http.ResponseWriter, genres []string, largeGenreID pgtype.Text, customized bool) {
	preferences := homeGenrePreferences{Genres: genres, Customized: customized}
	if largeGenreID.Valid && slices.Contains(homeMusicGenres, largeGenreID.String) && slices.Contains(genres, largeGenreID.String) {
		preferences.LargeGenreID = &largeGenreID.String
	}
	router.RespondWithJSON(w, http.StatusOK, preferences)
}

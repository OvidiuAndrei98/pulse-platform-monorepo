package users

import (
	"errors"
	"net/http"
	"slices"

	db "pulse-api/db/generated"
	"pulse-api/internal/router"

	"github.com/jackc/pgx/v5"
)

// The music subset of event categories used by Discover. General event types
// such as CONCERT or FESTIVAL are not music genres.
var homeMusicGenres = []string{
	"TECHNO", "HOUSE", "TRANCE", "HARDSTYLE", "DRUM & BASS",
	"HIP-HOP", "POP", "ROCK", "INDIE", "JAZZ",
}

type homeGenrePreferences struct {
	Genres []string `json:"genres"`
}

func validHomeGenres(genres, available []string) bool {
	if genres == nil || len(genres) != min(4, len(available)) {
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
	genres, err := h.Queries.GetHomeGenres(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		genres = []string{}
	} else if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Preferintele nu au putut fi incarcate")
		return
	}
	router.RespondWithJSON(w, http.StatusOK, homeGenrePreferences{Genres: genres})
}

func (h *Handler) HandleSaveHomeGenres(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	id, ok := preferenceUserID(r)
	if !ok {
		router.RespondWithError(w, http.StatusUnauthorized, "Utilizator neautentificat")
		return
	}
	var body homeGenrePreferences
	if !router.DecodeJSON(w, r, &body, 1024) {
		return
	}
	if !validHomeGenres(body.Genres, homeMusicGenres) {
		router.RespondWithError(w, http.StatusBadRequest, "INVALID_HOME_GENRES")
		return
	}
	genres, err := h.Queries.SaveHomeGenres(r.Context(), db.SaveHomeGenresParams{UserID: id, Genres: body.Genres})
	if err != nil {
		router.RespondWithError(w, http.StatusInternalServerError, "Preferintele nu au putut fi salvate")
		return
	}
	router.RespondWithJSON(w, http.StatusOK, homeGenrePreferences{Genres: genres})
}

package router

import (
	"net/http"

	"pulse-api/internal/common"
)

const HomeCityHeader = "X-Spottr-Home-City"

// An omitted city selects the legacy global contract. A present, invalid city
// must never silently select that contract.
func HomeCity(w http.ResponseWriter, r *http.Request) (string, bool) {
	values, present := r.URL.Query()["homeCity"]
	if !present {
		return "", true
	}
	if len(values) == 1 {
		if city := common.CanonicalPlanningCity(values[0]); city != "" {
			return city, true
		}
	}
	RespondWithError(w, http.StatusBadRequest, "INVALID_HOME_CITY")
	return "", false
}

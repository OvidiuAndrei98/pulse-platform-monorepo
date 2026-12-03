package users

import "testing"

func TestHomeGenresValidateAgainstAvailableTaxonomy(t *testing.T) {
	for _, tc := range []struct {
		selected  []string
		available []string
		valid     bool
	}{
		{[]string{}, []string{}, false},
		{nil, []string{}, false},
		{[]string{"JAZZ", "TECHNO"}, []string{"TECHNO", "JAZZ"}, true},
		{[]string{"JAZZ", "TECHNO", "HOUSE"}, homeMusicGenres, true},
		{[]string{"JAZZ", "TECHNO", "HOUSE", "POP"}, homeMusicGenres, true},
		{[]string{"JAZZ", "TECHNO", "HOUSE", "POP", "ROCK"}, homeMusicGenres, false},
		{[]string{"JAZZ"}, []string{"TECHNO", "JAZZ"}, false},
		{[]string{"ROCK", "TECHNO"}, []string{"TECHNO", "JAZZ"}, false},
		{[]string{"JAZZ", "JAZZ"}, []string{"TECHNO", "JAZZ"}, false},
	} {
		if validHomeGenres(tc.selected, tc.available) != tc.valid {
			t.Errorf("unexpected validation for %v against %v", tc.selected, tc.available)
		}
	}
}

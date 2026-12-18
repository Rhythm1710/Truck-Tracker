package api

import "testing"

func TestPhoneAllowed(t *testing.T) {
	cases := []struct {
		name    string
		allowed []string
		phone   string
		want    bool
	}{
		{"empty allowlist allows all", nil, "+919999999999", true},
		{"listed phone", []string{"+919992394539"}, "+919992394539", true},
		{"unlisted phone", []string{"+919992394539"}, "+919876543210", false},
		{"no partial match", []string{"+91999239453"}, "+919992394539", false},
	}
	for _, c := range cases {
		if got := phoneAllowed(c.allowed, c.phone); got != c.want {
			t.Errorf("%s: phoneAllowed(%v, %q) = %v, want %v", c.name, c.allowed, c.phone, got, c.want)
		}
	}
}

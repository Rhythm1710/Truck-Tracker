package store

import (
	"strings"
	"testing"
)

func TestTripStopQueriesScopeByOwner(t *testing.T) {
	for name, q := range map[string]string{
		"trips": listTripsSQL,
		"stops": listStopsSQL,
	} {
		if !strings.Contains(q, "d.id = $1") || !strings.Contains(q, "d.owner_id = $2") {
			t.Fatalf("%s query is not scoped to the device and its owner:\n%s", name, q)
		}
	}
}

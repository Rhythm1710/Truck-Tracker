package store

import (
	"strings"
	"testing"
)

func TestAlertQueriesScopeByOwner(t *testing.T) {
	checks := []struct {
		name string
		sql  string
		want string
	}{
		{"alerts", listAlertsSQL, "d.owner_id = $1"},
		{"ack", ackAlertSQL, "d.owner_id = $2"},
		{"geofences", listGeofencesSQL, "owner_id = $1"},
		{"delete geofence", deleteGeofenceSQL, "owner_id = $2"},
	}
	for _, c := range checks {
		if !strings.Contains(c.sql, c.want) {
			t.Fatalf("%s query is not scoped to the owner:\n%s", c.name, c.sql)
		}
	}
	if !strings.Contains(ackAlertSQL, "a.id = $1") {
		t.Fatal("ack query does not pin the alert id")
	}
	if !strings.Contains(deleteGeofenceSQL, "id = $1") {
		t.Fatal("delete query does not pin the geofence id")
	}
}

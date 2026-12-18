package api

// phoneAllowed reports whether phone may sign in. An empty allowlist allows
// everyone (keeps local dev working); otherwise the match is exact on the
// E.164 number Firebase returns, e.g. "+919876543210".
func phoneAllowed(allowed []string, phone string) bool {
	if len(allowed) == 0 {
		return true
	}
	for _, p := range allowed {
		if p == phone {
			return true
		}
	}
	return false
}

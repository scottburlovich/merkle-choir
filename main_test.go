package main

import (
	"github.com/scottburlovich/merkle-choir/internal/weather"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func get(t *testing.T, h http.Handler, path string) (*http.Response, string) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
	res := rec.Result()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

func TestHealthz(t *testing.T) {
	res, _ := get(t, newHandler(okAPI, weather.Handler(nil)), "/healthz")
	if res.StatusCode != 200 {
		t.Fatalf("healthz status %d", res.StatusCode)
	}
}

func TestServesEmbeddedFrontend(t *testing.T) {
	h := newHandler(okAPI, weather.Handler(nil))
	res, body := get(t, h, "/vendor/Tone.js")
	if res.StatusCode != 200 || len(body) < 100_000 {
		t.Fatalf("Tone.js: status %d, %d bytes; vendored bundle missing from embed", res.StatusCode, len(body))
	}
	res, body = get(t, h, "/lab.html")
	if res.StatusCode != 200 || !strings.Contains(body, "vendor/Tone.js") {
		t.Fatalf("lab.html: status %d, does not load vendor/Tone.js", res.StatusCode)
	}
	csp := res.Header.Get("Content-Security-Policy")
	for _, want := range []string{"default-src 'self'", "worker-src 'self' blob:", "object-src 'none'"} {
		if !strings.Contains(csp, want) {
			t.Fatalf("CSP %q lacks %q", csp, want)
		}
	}
}

// okAPI stands in for stream.Handler, whose own tests cover /healthz and /status.
var okAPI = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok\n")) })

package weather

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const okBody = `{"latitude":43.5,"current":{"time":"2026-12-12T12:00","interval":900,"weather_code":61,"cloud_cover":88,"rain":0.4,"showers":0.1,"snowfall":0,"wind_speed_10m":5.2,"temperature_2m":3.1}}`

// upstream fakes Open-Meteo, recording the query of every call.
func upstream(t *testing.T, body string) (*httptest.Server, *atomic.Int32, *atomic.Value) {
	var calls atomic.Int32
	var q atomic.Value
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		q.Store(r.URL.Query())
		w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return srv, &calls, &q
}

func clockAt(t *time.Time) func() time.Time { return func() time.Time { return *t } }

func TestGetSendsOnlyTheSnappedCellAndCaches(t *testing.T) {
	srv, calls, q := upstream(t, okBody)
	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	s := New(srv.URL, "test")
	s.Now = clockAt(&now)

	cur, err := s.Get(context.Background(), 43.65, -79.38)
	if err != nil {
		t.Fatal(err)
	}
	if cur != (Current{Code: 61, Cloud: 88, Rain: 0.5, Snow: 0, Wind: 5.2, Temp: 3.1}) {
		t.Fatalf("got %+v", cur)
	}
	got := q.Load().(url.Values)
	if got["latitude"][0] != "43.5" || got["longitude"][0] != "-79.5" || got["wind_speed_unit"][0] != "ms" {
		t.Fatalf("upstream saw %v", got)
	}
	// Another location in the same cell, within the TTL: cached.
	now = now.Add(20 * time.Minute)
	if _, err := s.Get(context.Background(), 43.7, -79.4); err != nil || calls.Load() != 1 {
		t.Fatalf("calls %d, err %v", calls.Load(), err)
	}
	// After the TTL: fetched again.
	now = now.Add(11 * time.Minute)
	s.Get(context.Background(), 43.7, -79.4)
	if calls.Load() != 2 {
		t.Fatalf("calls %d after TTL", calls.Load())
	}
}

func TestUpstreamCallsAreSpacedOut(t *testing.T) {
	srv, calls, _ := upstream(t, okBody)
	now := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	s := New(srv.URL, "test")
	s.Now = clockAt(&now)
	s.Get(context.Background(), 10, 10)
	if _, err := s.Get(context.Background(), 20, 20); err != ErrLimited {
		t.Fatalf("second cell within MinGap: err %v", err)
	}
	now = now.Add(MinGap)
	if _, err := s.Get(context.Background(), 20, 20); err != nil || calls.Load() != 2 {
		t.Fatalf("after MinGap: calls %d err %v", calls.Load(), err)
	}
	// Expired but limited: the stale entry is served rather than nothing.
	now = now.Add(TTL)
	s.Get(context.Background(), 30, 30)
	if cur, err := s.Get(context.Background(), 10, 10); err != nil || cur.Code != 61 {
		t.Fatalf("stale fallback: %+v %v", cur, err)
	}
}

func TestBadUpstreamResponsesAreRejected(t *testing.T) {
	for name, body := range map[string]string{
		"missing field": `{"current":{"weather_code":1,"cloud_cover":1,"rain":0,"showers":0,"snowfall":0,"temperature_2m":1}}`,
		"bad code":      strings.Replace(okBody, `"weather_code":61`, `"weather_code":612`, 1),
		"not json":      `<html>`,
		"null value":    strings.Replace(okBody, `"rain":0.4`, `"rain":null`, 1),
	} {
		if _, err := parse(strings.NewReader(body)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestHandler(t *testing.T) {
	srv, _, _ := upstream(t, okBody)
	h := Handler(New(srv.URL, "test"))
	for _, c := range []struct {
		q    string
		want int
	}{{"lat=43.6&lon=-79.4", 200}, {"lat=91&lon=0", 400}, {"lat=NaN&lon=0", 400}, {"lon=0", 400}} {
		rec := httptest.NewRecorder()
		h(rec, httptest.NewRequest("GET", "/weather?"+c.q, nil))
		if rec.Code != c.want {
			t.Errorf("%s: %d, want %d", c.q, rec.Code, c.want)
		}
		if c.want == 200 {
			var cur Current
			if err := json.NewDecoder(rec.Body).Decode(&cur); err != nil || cur.Code != 61 {
				t.Errorf("body %+v %v", cur, err)
			}
		}
	}
	rec := httptest.NewRecorder()
	Handler(nil)(rec, httptest.NewRequest("GET", "/weather?lat=1&lon=1", nil))
	if rec.Code != 404 {
		t.Errorf("weather off: %d", rec.Code)
	}
}

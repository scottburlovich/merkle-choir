// Package weather serves current conditions for a coarse location, fetched from Open-Meteo by
// the server so visitors' IP addresses never reach the weather service. Locations are snapped to a
// half-degree grid (about 55 km), results are cached per cell, and upstream calls are spaced out
// to stay inside Open-Meteo's free limits (under 10,000 a day, 600 a minute).
package weather

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"
)

// Current is what the page gets: Open-Meteo's current conditions, checked and trimmed.
type Current struct {
	Code  int     `json:"code"`  // WMO weather code
	Cloud float64 `json:"cloud"` // cloud cover, %
	Rain  float64 `json:"rain"`  // rain and showers, mm in the last 15 min
	Snow  float64 `json:"snow"`  // snowfall, cm in the last 15 min
	Wind  float64 `json:"wind"`  // wind speed at 10 m, m/s
	Temp  float64 `json:"temp"`  // air temperature at 2 m, °C
}

const (
	TTL      = 30 * time.Minute
	MinGap   = 10 * time.Second // at most 8,640 upstream calls a day
	MaxCells = 1024
	Grid     = 0.5 // degrees
)

type cell struct{ lat, lon float64 }

type entry struct {
	cur Current
	at  time.Time
}

type Service struct {
	URL       string // forecast endpoint, e.g. https://api.open-meteo.com/v1/forecast
	UserAgent string
	Client    *http.Client
	Now       func() time.Time

	mu    sync.Mutex
	cache map[cell]entry
	last  time.Time // last upstream call
}

func New(endpoint, userAgent string) *Service {
	return &Service{URL: endpoint, UserAgent: userAgent, Client: &http.Client{Timeout: 5 * time.Second}, Now: time.Now, cache: map[cell]entry{}}
}

var ErrLimited = errors.New("weather: upstream call limit, try later")

// Snap rounds a location to the centre of its grid cell: the only coordinates sent upstream.
func Snap(lat, lon float64) (float64, float64) {
	s := func(v float64) float64 { return math.Round(v/Grid) * Grid }
	return s(lat), s(lon)
}

// Get returns the conditions for a location's cell: cached if fresh, otherwise fetched, if the
// call spacing allows; when it does not, a stale entry is better than none.
func (s *Service) Get(ctx context.Context, lat, lon float64) (Current, error) {
	la, lo := Snap(lat, lon)
	c := cell{la, lo}
	now := s.Now()
	s.mu.Lock()
	e, ok := s.cache[c]
	if ok && now.Sub(e.at) < TTL {
		s.mu.Unlock()
		return e.cur, nil
	}
	if now.Sub(s.last) < MinGap || (!ok && len(s.cache) >= MaxCells && !s.evict(now)) {
		s.mu.Unlock()
		if ok {
			return e.cur, nil
		}
		return Current{}, ErrLimited
	}
	s.last = now
	s.mu.Unlock()

	cur, err := s.fetch(ctx, la, lo)
	if err != nil {
		if ok {
			return e.cur, nil
		}
		return Current{}, err
	}
	s.mu.Lock()
	s.cache[c] = entry{cur, now}
	s.mu.Unlock()
	return cur, nil
}

// evict drops expired entries; reports whether there is now room. Caller holds mu.
func (s *Service) evict(now time.Time) bool {
	for c, e := range s.cache {
		if now.Sub(e.at) >= TTL {
			delete(s.cache, c)
		}
	}
	return len(s.cache) < MaxCells
}

func (s *Service) fetch(ctx context.Context, lat, lon float64) (Current, error) {
	q := url.Values{}
	q.Set("latitude", strconv.FormatFloat(lat, 'f', 1, 64))
	q.Set("longitude", strconv.FormatFloat(lon, 'f', 1, 64))
	q.Set("current", "weather_code,cloud_cover,rain,showers,snowfall,wind_speed_10m,temperature_2m")
	q.Set("wind_speed_unit", "ms")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.URL+"?"+q.Encode(), nil)
	if err != nil {
		return Current{}, err
	}
	req.Header.Set("User-Agent", s.UserAgent)
	res, err := s.Client.Do(req)
	if err != nil {
		return Current{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return Current{}, fmt.Errorf("weather: upstream %s", res.Status)
	}
	return parse(io.LimitReader(res.Body, 64<<10))
}

// parse checks Open-Meteo's response: every field present, finite and in range.
func parse(r io.Reader) (Current, error) {
	var body struct {
		Current struct {
			Code    *float64 `json:"weather_code"`
			Cloud   *float64 `json:"cloud_cover"`
			Rain    *float64 `json:"rain"`
			Showers *float64 `json:"showers"`
			Snow    *float64 `json:"snowfall"`
			Wind    *float64 `json:"wind_speed_10m"`
			Temp    *float64 `json:"temperature_2m"`
		} `json:"current"`
	}
	if err := json.NewDecoder(r).Decode(&body); err != nil {
		return Current{}, fmt.Errorf("weather: %w", err)
	}
	c := body.Current
	vals := []*float64{c.Code, c.Cloud, c.Rain, c.Showers, c.Snow, c.Wind, c.Temp}
	for _, v := range vals {
		if v == nil || math.IsNaN(*v) || math.IsInf(*v, 0) {
			return Current{}, errors.New("weather: missing or invalid field")
		}
	}
	code := *c.Code
	if code < 0 || code > 99 || code != math.Trunc(code) {
		return Current{}, errors.New("weather: bad weather code")
	}
	clamp := func(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }
	return Current{
		Code:  int(code),
		Cloud: clamp(*c.Cloud, 0, 100),
		Rain:  clamp(*c.Rain+*c.Showers, 0, 500),
		Snow:  clamp(*c.Snow, 0, 500),
		Wind:  clamp(*c.Wind, 0, 150),
		Temp:  clamp(*c.Temp, -100, 70),
	}, nil
}

// Handler serves GET /weather?lat=..&lon=.. ; with no service (demo mode, or weather off) it
// answers 404 and the page keeps clear skies.
func Handler(s *Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if s == nil {
			http.Error(w, "weather off", http.StatusNotFound)
			return
		}
		lat, err1 := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
		lon, err2 := strconv.ParseFloat(r.URL.Query().Get("lon"), 64)
		if err1 != nil || err2 != nil || !(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180) {
			http.Error(w, "lat and lon required", http.StatusBadRequest)
			return
		}
		cur, err := s.Get(r.Context(), lat, lon)
		if err != nil {
			if errors.Is(err, ErrLimited) {
				w.Header().Set("Retry-After", "60")
			}
			http.Error(w, "weather unavailable", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(cur)
	}
}

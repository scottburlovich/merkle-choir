package stream

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
)

// Handler serves /healthz, /status and /ws.
func Handler(agg *Aggregator, hub *Hub, sources []ingest.Source, mode string) http.Handler {
	mux := http.NewServeMux()
	// Liveness: the HTTP server is up and the processor ticked recently. Upstream logs are
	// deliberately not part of it, so a dead log cannot cause a restart loop.
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if time.Since(time.Unix(0, agg.LastTick.Load())) > 5*time.Second {
			http.Error(w, "processor not ticking", http.StatusServiceUnavailable)
			return
		}
		fmt.Fprintln(w, "ok")
	})
	mux.HandleFunc("GET /status", func(w http.ResponseWriter, r *http.Request) {
		hs := make([]ingest.Health, len(sources))
		for i, s := range sources {
			hs[i] = s.Health()
		}
		clients, ips := hub.Counts()
		st := struct {
			Mode      string          `json:"mode"`
			Feed      string          `json:"feed"`
			Sources   []ingest.Health `json:"sources"`
			Processor StatsSnapshot   `json:"processor"`
			Clients   int             `json:"clients"`
			ClientIPs int             `json:"clientIPs"`
			Note      string          `json:"note"`
		}{mode, feedState(hs), hs, agg.Stats.Snapshot(), clients, ips,
			"Source and processor counters cover different intervals (a 4096-certificate buffer sits between them) and are not expected to reconcile."}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		if st.Feed == FeedDown {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
		json.NewEncoder(w).Encode(st)
	})
	mux.Handle("GET /ws", hub)
	return mux
}

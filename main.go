package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
	"github.com/scottburlovich/merkle-choir/internal/stream"
	"github.com/scottburlovich/merkle-choir/internal/weather"
	"github.com/scottburlovich/merkle-choir/web"
)

func main() {
	addr := flag.String("addr", ":8080", "listen address")
	healthcheck := flag.Bool("healthcheck", false, "probe the local /healthz and exit (for container healthchecks)")
	configPath := flag.String("config", "/config.yaml", "configuration file")
	printMode := flag.Bool("print", false, "tracer: tail the logs, print flagged names and a Markdown report, then exit")
	all := flag.Bool("all", false, "with -print: include logs that are disabled in the config")
	duration := flag.Duration("duration", 10*time.Minute, "with -print: how long to run")
	verbose := flag.Bool("v", false, "with -print: print every issuance")
	flag.Parse()

	if *healthcheck {
		os.Exit(probe(*addr))
	}
	if *printMode {
		cfg, err := loadConfig(*configPath)
		if err != nil {
			log.Fatal(err)
		}
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		if err := runPrint(ctx, cfg, *all, *duration, *verbose, os.Stdout); err != nil {
			log.Fatal(err)
		}
		return
	}

	cfg, err := loadConfig(*configPath)
	if err != nil {
		log.Fatal(err)
	}
	if err := serve(*addr, cfg); err != nil {
		log.Fatal(err)
	}
}

// serve runs sources → processor → hub behind the HTTP server until SIGINT/SIGTERM.
func serve(addr string, cfg *Config) error {
	sources, err := cfg.buildSources(false)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	agg := stream.NewAggregator(cfg.Mode, score.New(cfg.Scoring),
		ingest.NewDedupe(cfg.Dedupe.Window, cfg.Dedupe.MaxPerGen), cfg.Stream.MaxEventAge, uint64(time.Now().UnixNano()))
	hub := stream.NewHub(cfg.Stream.MaxClients, cfg.Stream.MaxPerIP, cfg.Stream.AllowedOrigins)
	in := make(chan ingest.Cert, cfg.Ingest.ChannelSize)
	var wg sync.WaitGroup
	for _, s := range sources {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.Run(ctx, in); err != nil && ctx.Err() == nil {
				log.Printf("source %s stopped: %v", s.Name(), err)
			}
		}()
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		stream.Process(ctx, in, agg, sources, 500*time.Millisecond, hub.Broadcast)
	}()

	var wx *weather.Service
	if cfg.Weather.URL != "" && cfg.Mode != "demo" {
		wx = weather.New(cfg.Weather.URL, cfg.UserAgent)
	}
	srv := &http.Server{Addr: addr, Handler: newHandler(stream.Handler(agg, hub, sources, cfg.Mode), weather.Handler(wx)),
		ReadHeaderTimeout: 5 * time.Second}
	errc := make(chan error, 1)
	go func() {
		log.Printf("%s mode, %d source(s), listening on %s", cfg.Mode, len(sources), addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errc <- err
			stop()
		}
	}()
	<-ctx.Done() // sources and processor stop with ctx

	// Fresh deadline: the application context is already cancelled. srv.Shutdown does not
	// track hijacked WebSocket connections, so the hub closes those itself, concurrently.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var sd sync.WaitGroup
	sd.Add(2)
	go func() { defer sd.Done(); hub.Shutdown(shutdownCtx) }()
	go func() {
		defer sd.Done()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("http shutdown: %v", err)
		}
	}()
	sd.Wait()
	wg.Wait()
	select {
	case err := <-errc:
		return err
	default:
		return nil
	}
}

// newHandler serves the API (/healthz, /status, /ws), current weather and the embedded frontend.
func newHandler(api, wx http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /healthz", api)
	mux.Handle("GET /status", api)
	mux.Handle("GET /ws", api)
	mux.Handle("GET /weather", wx)
	mux.Handle("GET /", http.FileServerFS(web.FS))
	return securityHeaders(mux)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		// Tone.js builds its clock Worker and AudioWorklet modules from blob: URLs created by our own scripts.
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' blob:; connect-src 'self' blob:; worker-src 'self' blob:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

func probe(addr string) int {
	c := http.Client{Timeout: 2 * time.Second}
	host := addr
	if len(host) > 0 && host[0] == ':' {
		host = "127.0.0.1" + host
	}
	resp, err := c.Get("http://" + host + "/healthz")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

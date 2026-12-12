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
	"syscall"
	"time"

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

	srv := &http.Server{Addr: *addr, Handler: newHandler(), ReadHeaderTimeout: 5 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("listening on %s", *addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()

	// Fresh deadline: the application context is already cancelled.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown: %v", err)
	}
}

func newHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "ok")
	})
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

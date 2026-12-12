package main

import (
	"crypto/x509"
	"encoding/base64"
	"fmt"
	"log"
	"os"
	"time"

	"go.yaml.in/yaml/v3"

	"github.com/scottburlovich/merkle-choir/internal/ingest"
	"github.com/scottburlovich/merkle-choir/internal/score"
)

type Config struct {
	Mode      string `yaml:"mode"` // live (default) | demo
	UserAgent string `yaml:"userAgent"`
	Fixture   struct {
		Seed uint64 `yaml:"seed"`
		Rate int    `yaml:"rate"`
	} `yaml:"fixture"`
	Stream struct {
		MaxEventAge    time.Duration `yaml:"maxEventAge"`
		MaxClients     int           `yaml:"maxClients"`
		MaxPerIP       int           `yaml:"maxPerIP"`
		AllowedOrigins []string      `yaml:"allowedOrigins"`
	} `yaml:"stream"`
	Ingest struct {
		MaxLag       int64         `yaml:"maxLag"`
		PollInterval time.Duration `yaml:"pollInterval"`
		ChannelSize  int           `yaml:"channelSize"`
	} `yaml:"ingest"`
	Dedupe struct {
		Window    time.Duration `yaml:"window"`
		MaxPerGen int           `yaml:"maxPerGen"`
	} `yaml:"dedupe"`
	Weather struct {
		URL string `yaml:"url"` // Open-Meteo forecast endpoint; empty turns weather off (the page keeps clear skies)
	} `yaml:"weather"`
	Logs    []LogConfig     `yaml:"logs"`
	CAs     ingest.CAMapper `yaml:"cas"`
	Scoring score.Config    `yaml:"scoring"`
}

type LogConfig struct {
	Name      string    `yaml:"name"`
	Operator  string    `yaml:"operator"`
	Type      string    `yaml:"type"` // static | rfc6962
	URL       string    `yaml:"url"`
	Key       string    `yaml:"key"` // base64 DER SubjectPublicKeyInfo
	ExpiryEnd time.Time `yaml:"expiryEnd"`
	Enabled   bool      `yaml:"enabled"`
}

func loadConfig(path string) (*Config, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var c Config
	if err := yaml.Unmarshal(b, &c); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if c.Ingest.ChannelSize <= 0 {
		c.Ingest.ChannelSize = 4096
	}
	switch c.Mode {
	case "":
		c.Mode = "live"
	case "live", "demo":
	default:
		return nil, fmt.Errorf("%s: mode must be live or demo", path)
	}
	if c.Stream.MaxEventAge <= 0 {
		c.Stream.MaxEventAge = 120 * time.Second
	}
	if c.Stream.MaxClients <= 0 {
		c.Stream.MaxClients = 150
	}
	if c.Dedupe.Window <= 0 || c.Dedupe.MaxPerGen <= 0 {
		return nil, fmt.Errorf("%s: dedupe.window and dedupe.maxPerGen are required", path)
	}
	return &c, nil
}

// buildSources constructs the configured log sources (all of them with all=true).
func (c *Config) buildSources(all bool) ([]ingest.Source, error) {
	if c.Mode == "demo" {
		var brands []string
		for _, b := range c.Scoring.Brands {
			brands = append(brands, b.Name)
		}
		f, err := ingest.NewFixture(ingest.FixtureConfig{Name: "demo", Seed: c.Fixture.Seed, Rate: c.Fixture.Rate, Brands: brands})
		if err != nil {
			return nil, err
		}
		return []ingest.Source{f}, nil
	}
	var out []ingest.Source
	for _, l := range c.Logs {
		if !l.Enabled && !all {
			continue
		}
		if !l.ExpiryEnd.IsZero() && time.Until(l.ExpiryEnd) < 45*24*time.Hour {
			log.Printf("warning: log %s covers expiries only until %s; rotate it (docs/operations.md)", l.Name, l.ExpiryEnd.Format(time.DateOnly))
		}
		der, err := base64.StdEncoding.DecodeString(l.Key)
		if err != nil {
			return nil, fmt.Errorf("log %s: key: %w", l.Name, err)
		}
		var src ingest.Source
		switch l.Type {
		case "static":
			pub, err := x509.ParsePKIXPublicKey(der)
			if err != nil {
				return nil, fmt.Errorf("log %s: key: %w", l.Name, err)
			}
			src, err = ingest.NewStatic(ingest.StaticConfig{
				Name: l.Name, MonitoringPrefix: l.URL, PublicKey: pub, UserAgent: c.UserAgent,
				MaxLag: c.Ingest.MaxLag, PollInterval: c.Ingest.PollInterval, CAs: c.CAs,
			})
			if err != nil {
				return nil, err
			}
		case "rfc6962":
			src, err = ingest.NewRFC6962(ingest.RFC6962Config{
				Name: l.Name, URL: l.URL, PublicKeyDER: der, UserAgent: c.UserAgent,
				MaxLag: c.Ingest.MaxLag, PollInterval: c.Ingest.PollInterval, CAs: c.CAs,
			})
			if err != nil {
				return nil, err
			}
		default:
			return nil, fmt.Errorf("log %s: unknown type %q", l.Name, l.Type)
		}
		out = append(out, src)
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("no logs selected")
	}
	return out, nil
}

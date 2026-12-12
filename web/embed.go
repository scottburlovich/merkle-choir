// Package web holds the frontend, embedded into the binary.
// vendor/ is generated inside Docker (see Dockerfile "web" stage) and never committed.
package web

import "embed"

//go:embed *.html *.css *.js vendor samples
var FS embed.FS

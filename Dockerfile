# syntax=docker/dockerfile:1
# Every stage is reproducible from a clean clone; only Docker is required on the host.

ARG GO_IMAGE=golang:1.27.5-bookworm@sha256:d4287285014a0f2664e06158c254c19ac707abbdc2120e66cf6a5b6b6d29ed8f
ARG NODE_IMAGE=node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f
ARG RUNTIME_IMAGE=gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab

# --- web: install pinned frontend deps into the layer and vendor Tone.js ---
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN mkdir -p vendor && cp node_modules/tone/build/Tone.js node_modules/tone/build/Tone.js.LICENSE.txt vendor/

# --- deps: Go module cache baked into the layer (no cache mount), so tests run offline ---
FROM --platform=$BUILDPLATFORM ${GO_IMAGE} AS deps
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download

# --- src: sources plus the vendored frontend, shared by test and build ---
FROM deps AS src
COPY . .
COPY --from=web /src/web/vendor/ web/vendor/

# --- test: precompile race-instrumented tests into the layer; run with `go test -race ./...` ---
FROM src AS test
RUN go test -race -run '^$' ./...
CMD ["go", "test", "-race", "./..."]

# --- build: static binary for the target platform ---
FROM src AS build
ARG TARGETOS TARGETARCH
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /choir .

# --- final: distroless, non-root; ships /etc/ssl/certs/ca-certificates.crt ---
FROM ${RUNTIME_IMAGE} AS final
COPY --from=build /choir /choir
COPY config.yaml config.demo.yaml /
USER nonroot
EXPOSE 8080
STOPSIGNAL SIGTERM
ENTRYPOINT ["/choir"]

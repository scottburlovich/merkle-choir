# Sample fetch/transcode tool: run with `docker compose run --rm samples`.
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-numpy ca-certificates \
 && rm -rf /var/lib/apt/lists/*

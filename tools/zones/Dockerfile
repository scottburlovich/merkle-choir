# Generates web/zones.js from the IANA time zone database (public domain), as packaged by Debian.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tzdata python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /tools
CMD ["python3", "/tools/gen.py"]

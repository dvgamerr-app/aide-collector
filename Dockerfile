# Apostate (stealth Chromium, GPL-3.0) is driven as an external binary through playwright-core. Its builds are glibc,
# so this image is Debian rather than Alpine. ADD verifies each archive against its published sha256.
ARG TARGETARCH
ARG APOSTATE_VERSION=0.5.1
ARG APOSTATE_CHROMIUM=155.0.8059.31

FROM scratch AS apostate-amd64
ARG APOSTATE_VERSION
ARG APOSTATE_CHROMIUM
ADD --checksum=sha256:351955271b7ba1aed314bf14c2d64f6bd59bfdcb5c4a1541c9c921c570ff97bb \
  https://github.com/heretic-tech/apostate/releases/download/v${APOSTATE_VERSION}/apostate-${APOSTATE_CHROMIUM}-linux-x64.tar.zst /apostate.tar.zst

FROM scratch AS apostate-arm64
ARG APOSTATE_VERSION
ARG APOSTATE_CHROMIUM
ADD --checksum=sha256:e63e3023e4a691a1ee104074331894dec18567a41b42472e782c910588453a7c \
  https://github.com/heretic-tech/apostate/releases/download/v${APOSTATE_VERSION}/apostate-${APOSTATE_CHROMIUM}-linux-arm64.tar.zst /apostate.tar.zst

# hadolint ignore=DL3006
FROM apostate-${TARGETARCH} AS apostate

FROM oven/bun:1.4.4

LABEL org.opencontainers.image.source="https://github.com/dvgamerr-app/aide-collector"

WORKDIR /app

# tini is PID 1 so orphaned Chromium children are reaped instead of piling up as zombies.
COPY --from=apostate /apostate.tar.zst /tmp/apostate.tar.zst

# hadolint ignore=DL3008
RUN set -eux; \
  apt-get update; \
  asound=libasound2; \
  if apt-cache show libasound2t64 >/dev/null 2>&1; then asound=libasound2t64; fi; \
  apt-get install -y --no-install-recommends "$asound" fonts-liberation libatk-bridge2.0-0 libatk1.0-0 libcairo2 \
    libcups2 libdrm2 libgbm1 libnss3 libpango-1.0-0 libxcomposite1 libxdamage1 libxfixes3 libxkbcommon0 libxrandr2 \
    libxshmfence1 tini zstd; \
  rm -rf /var/lib/apt/lists/*; \
  mkdir -p /opt/apostate; \
  tar --zstd -xf /tmp/apostate.tar.zst -C /opt/apostate; \
  rm /tmp/apostate.tar.zst; \
  ln -s "$(find /opt/apostate -maxdepth 4 -name chrome -type f -print -quit)" /usr/local/bin/apostate-chrome; \
  apostate-chrome --version
ENV CHROME_PATH=/usr/local/bin/apostate-chrome

COPY package.json bun.lock ./
COPY ./src/ ./src/

RUN bun install --frozen-lockfile --ignore-scripts --production

EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["bun", "/app/src/index.js"]

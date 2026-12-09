FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
ARG LITESTREAM_VERSION=0.5.11
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && arch="$(dpkg --print-architecture)" \
  && case "$arch" in amd64) arch=x86_64 ;; esac \
  && curl -fsSL -o /tmp/litestream.deb "https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-${LITESTREAM_VERSION}-linux-${arch}.deb" \
  && dpkg -i /tmp/litestream.deb \
  && rm /tmp/litestream.deb \
  && apt-get purge -y curl \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*

# The server runs from here, migrations load from ./drizzle, or ./drizzle-pg on Postgres
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/build ./build
COPY drizzle ./drizzle
COPY drizzle-pg ./drizzle-pg
COPY litestream.yml /etc/litestream.yml
COPY scripts/start.sh ./start.sh

RUN mkdir -p /data && chown node:node /data
ENV DATABASE_PATH=/data/where.db PORT=3000
# glibc gives each libvips thread its own malloc arena and never hands the memory back, which is
# how sharp creeps toward the 512 MB limit. Two arenas keep it bounded.
ENV MALLOC_ARENA_MAX=2
EXPOSE 3000

CMD ["./start.sh"]

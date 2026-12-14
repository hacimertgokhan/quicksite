# syntax=docker/dockerfile:1
FROM rust:1.100-slim-bookworm@sha256:e7e97f5b70b6b2ddad4aa07a235d2cf56863618ea254483aebf9e93fbac6f3bc AS api
WORKDIR /work
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/work/target cargo build --locked --release && cp target/release/quicksite /quicksite

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS web
WORKDIR /ui
COPY dashboard/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY dashboard/ ./
RUN npm run build

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
WORKDIR /app
# Pull signed security updates when rebuilding the pinned runtime layer.
ARG SECURITY_EPOCH=0
RUN echo "Runtime update batch: $SECURITY_EPOCH" && apt-get update -o APT::Update::Error-Mode=any && apt-get -y --no-install-recommends upgrade && rm -rf /var/lib/apt/lists/*
RUN mkdir /data && chown 10001:10001 /data
COPY --from=api /quicksite /app/quicksite
COPY --from=web /ui/dist /app/dashboard/dist
USER 10001:10001
ENV BIND=0.0.0.0:8787 DATABASE=/data/quicksite.db
EXPOSE 8787
ENTRYPOINT ["/app/quicksite"]

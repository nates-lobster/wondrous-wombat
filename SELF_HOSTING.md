# Self-Hosting Osmosis

Osmosis runs as a **single Node.js process** with **one SQLite database file** (`data/osmosis.db`). No Firebase, Postgres, Redis, or paid auth provider is required.

## Requirements

- Node.js **22+** (uses the built-in `node:sqlite` and `node:crypto` modules — zero native C++ addons)
- A domain pointing to your server (Cloudflare Tunnel recommended for instant HTTPS with zero open ports)

## Quick Start on Your Server

```sh
npm install
npm run build
NODE_ENV=production PORT=3000 DATA_DIR=/var/lib/osmosis node server.ts
```

Visit your Cloudflare domain once routed to `http://127.0.0.1:3000`.

## Cloudflare Tunnel (`cloudflared`) Example

Point your domain (e.g., `study.yourdomain.com`) to `http://127.0.0.1:3000`:

```yaml
# ~/.cloudflared/config.yml
tunnel: <your-tunnel-id>
credentials-file: /root/.cloudflared/<your-tunnel-id>.json

ingress:
  - hostname: study.yourdomain.com
    service: http://127.0.0.1:3000
  - service: http_status:404
```

Cloudflare handles HTTPS termination automatically, and Osmosis detects `X-Forwarded-Proto: https` to issue secure `HttpOnly; Secure; SameSite=None; Partitioned` session cookies.

## Backups

Because all accounts, workspaces, questions, cards, sessions, checkpoints, and share links live in one SQLite WAL database, back up cleanly at any time with:

```sh
sqlite3 /var/lib/osmosis/osmosis.db ".backup '/backups/osmosis-$(date +%F).db'"
```

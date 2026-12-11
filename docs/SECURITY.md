# Security assumptions

What the game currently trusts. If one of these stops being true, revisit the matching code.

- The server is the single authority on game state. The client is untrusted: every action is validated server side against the shared Zod schemas.
- One server process owns the SQLite file. Nothing else writes to it while the server runs.
- TLS terminates at Caddy on the VPS. The app itself listens on localhost only.
- Sessions are opaque server-side tokens with a 30-day sliding expiry. A stolen token is a stolen account until it expires or is revoked.
- Admin routes are reachable only by admin accounts. There is no separate admin network boundary.
- Secrets (session keys, API keys) live in environment files outside the repo and are never committed.
- Backups and their mirror hold full player data and are treated as sensitive as the live database.

# ADR 012: Mock login for running the app locally

**Status**: Accepted
**Date**: 2026-12-24

## Decision

Supabase login stays and is the default. `AUTH_MODE=mock` replaces it with one fixed user, so the app can run on your own computer without a Supabase project.

## How it works

- `requireAuth` still runs on every API request. In mock mode it sets the user to `default_user`, the owner of games stored before accounts existed.
- The frontend asks `GET /api/auth/mode` before it opens the first page. Any answer other than `mock`, or none within 3 seconds, means the Supabase login.
- Without `AUTH_MODE=mock` nothing changes: 500 if Supabase is not configured, 401 without a valid token.

## Limits

- Mock mode answers only to `localhost`, `127.0.0.1` or `[::1]`, sends no CORS headers, and refuses changes sent from other websites.
- This protects against websites, not against other computers: a program can fake the `Host` header, and the server listens on all network interfaces. Keep the port closed to the network; in Docker publish it as `127.0.0.1:3000:3000`.
- The Angular dev server (`ng serve`) rewrites `Host`, so the check does not cover it. Do not start it with `--host 0.0.0.0` in mock mode.
- Games imported in mock mode belong to `default_user` and do not appear under a Supabase account.

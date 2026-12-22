# Cloudflare module

- **R2:** one bucket per environment (`games/<packageId>/…` and `media/…`, which is the app's storage contract). It is served through two custom domains
  on the **separate CDN zone** (`play.` for `GAME_ORIGIN=https://play…/games` and `media.` for `MEDIA_PUBLIC_URL=https://media…/media`), with
  `min_tls = 1.2`. The r2.dev URL is disabled.
- **Tokens (micro-segmentation):** `app_rw` has object read/write on this bucket only and can be IP-restricted to the app egress IPs. `backup_ro` has
  object read only, for rclone backups and verification. Both expire `token_ttl_days` after `token_rotation_anchor`; bump the anchor to rotate.
  The CDN itself needs no token, because public reads go through the custom domains.
- **Response headers:** the game host gets the sandbox CSP with `frame-ancestors <app_origin>`, nosniff,
  `Origin-Agent-Cluster: ?1`, CORP cross-origin and `ACAO: *` without credentials. The opaque-origin sandboxed frame needs those last two to load its own assets.
  The media host gets `default-src 'none'; sandbox`, nosniff and CORP cross-origin.
- **WAF:** CDN hosts accept only GET/HEAD/OPTIONS, each host is confined to its prefix, and S3 API query probes are blocked. The Cloudflare Managed and OWASP
  Core rulesets (Pro+) run, and an optional attack-score challenge (Business+) is available. Bot Fight Mode is on, TLS ≥ 1.2 with TLS 1.3 on, Always HTTPS and HSTS (preload).
- **Site zone (`site.tf`)** is created only if the site is proxied by Cloudflare. It adds the admin IP/country allowlist, edge rate limits
  for `/api/auth/*` and `/api/v1/*`, the managed WAF and the same TLS settings. If you proxy Vercel, keep `TRUSTED_PROXY_HOPS`
  correct (the client IP then arrives in `CF-Connecting-IP`).

**Plan notes:** the managed rulesets need Pro or higher. On the Free plan, rate-limit rules are limited to a 10 s period. The
legacy `cf.threat_score` is deprecated (always 0), so it is not used.

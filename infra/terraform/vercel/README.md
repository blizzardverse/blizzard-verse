# Vercel module

This module hardens an **existing** project (`project_id`). It neither creates nor imports the project.

- **Env vars:** non-secret `config` per target (`sensitive = false`). Secrets use `sensitive = true` plus **`value_wo`** (write-only):
  values come from the ephemeral `TF_VAR_secrets` and are never stored in state or plans. Production and preview get separate
  entries, and their values must be generated independently. Increment `secrets_version` to push new values.
- **Deployment protection:** Vercel Authentication for previews and production deployment URLs.
  `vercel_project_protection_bypass` covers automation; store its output as the GitHub secret `VERCEL_AUTOMATION_BYPASS_SECRET` for `zap.yml`.
- **Static IPs:** with `static_ip_regions`, the project's egress comes from fixed IPs. Feed them into the Atlas access list and the R2 token
  condition, so the database is not open to `0.0.0.0/0`. (Secure Compute on Enterprise is the alternative and adds private networking.)
- **Firewall:** OWASP managed rules (deny), bot protection (challenge), AI crawlers denied, `/admin` + `/api/admin` IP and/or country
  allowlists, per-IP rate limits on `/api/auth/` and `/api/v1/`, blocking of dotfile/source probes, and a permanent IP blocklist (`blocked_ips`, for
  incident response).

**Not configurable:** TLS between clients and Vercel's edge is managed by Vercel (TLS 1.2+, automatic certificates). There is no
customer-controlled mTLS between Vercel's edge and functions.

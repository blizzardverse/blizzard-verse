# Zero trust & micro-segmentation map

Principle: no hop is trusted because of where it sits on the network. Each connection is (1) encrypted, (2) authenticated
with an identity scoped to that service and that environment, (3) reachable only from the callers that need it.

| Hop | Encryption | Identity | Network restriction | Where |
|---|---|---|---|---|
| Browser → app | TLS (Vercel edge, HSTS preload) | Admin: session cookie + CSRF + per-route permission + JIT elevation. Public: anon cookie + rate limits | Vercel Firewall (admin IP/country allowlist optional) | A, `infra/terraform/vercel` |
| App → MongoDB Atlas | TLS ≥ 1.2 (cluster minimum) | **X.509 client certificate** (mutual TLS) or **AWS IAM role**. No password. `readWrite` on one DB, scoped to one cluster | IP access list = Vercel Static IPs / NAT IPs, or **PrivateLink** with an empty list. Never `0.0.0.0/0` in production | `infra/terraform/atlas` |
| Scripts / CI → Atlas | TLS | Separate **migration** user (`MONGODB_ADMIN_URI`), short-lived cert (1 month) | Operator/CI IPs only | `scripts/lib/admin-env.ts` |
| App → Redis | `rediss://` (TLS) | **ACL user** (not `default`) limited to keys `bv:*` and the commands used (see below) | Provider IP allowlist / private endpoint | C (`rate-limit.ts`), your Redis provider |
| App → R2 | HTTPS | API token scoped to **one bucket**, object read/write only, optional IP condition, expires | `condition.request_ip` = app egress IPs | `infra/terraform/cloudflare` |
| CDN → public | HTTPS, TLS ≥ 1.2 | none (public read) | GET/HEAD only, host confined to its prefix, r2.dev off | `infra/terraform/cloudflare` |
| Backups → R2 | HTTPS | **read-only** token | operator IPs | `cloudflare_api_token.backup_ro` |
| Vercel Cron → app | TLS | `Authorization: Bearer CRON_SECRET` (constant-time) | — | `/api/cron/[job]` |
| App → outbound internet | TLS | — | `egressFetch` deny-by-default allowlist (`EGRESS_ALLOWLIST` + derived hosts). On K8s also a NetworkPolicy / Cilium FQDN policy | C, `infra/k8s` |
| CI → cloud (sign, attest, Terraform) | TLS | **GitHub OIDC** (no stored signing keys; Terraform via OIDC-assumed roles) | — | `.github/workflows/supply-chain.yml` |

## Redis ACL (example)

```
ACL SETUSER bv-app on >${REDIS_PASSWORD} ~bv:* resetchannels -@all \
  +get +set +del +incr +incrby +pexpire +pttl +expire +ttl +eval +evalsha +multi +exec \
  +zadd +zremrangebyscore +zremrangebyrank +zcard +zcount +ping
```
Adjust to the commands in `rate-limit.ts` and B's detection list (docs/SECURITY-CONTRACTS.md). Use one user per environment.
Managed providers (Upstash, Redis Cloud) offer equivalent per-database ACLs.

## Environment separation

| | production | staging / preview |
|---|---|---|
| Atlas project | `blizzardverse-prod` | `blizzardverse-staging` |
| R2 bucket + tokens | `blizzardverse-prod` | `blizzardverse-staging` |
| Redis database + ACL user | prod | staging |
| App secrets / keyring | generated for prod | generated separately |
| Vercel env target | `production` | `preview` |
| Terraform state | `…/prod/*.tfstate` | `…/staging/*.tfstate` |

`pnpm security:posture` catches a credential reused **within** one environment. Reuse **across** environments is prevented by
generating every value separately (the Vercel module keeps a separate entry per target). Never copy values between environments.

## What is not zero-trust (honest gaps)

- Vercel edge → function traffic is internal to Vercel, and there is no customer mTLS.
- R2, Redis and Resend still use static credentials (scoped, expiring or rotatable, IP-conditioned where supported).
- Vercel functions have no network egress firewall. Egress is enforced in code (`egressFetch`) only.

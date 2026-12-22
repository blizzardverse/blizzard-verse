# Infrastructure as code

Three independent root modules, one state file each **per environment** (production and staging never share a
state, a credential or a project):

| Module | Manages | Provider |
|---|---|---|
| [`atlas/`](atlas/README.md) | Atlas project, M10+ cluster, TLS ≥ 1.2, JS off, auditing, backups/PITR, optional customer KMS (AWS), IP access list / PrivateLink, passwordless DB users (X.509 or AWS IAM), alerts | `mongodb/mongodbatlas ~> 2.0` (+ `hashicorp/aws ~> 6.0` for KMS/PrivateLink) |
| [`cloudflare/`](cloudflare/README.md) | R2 bucket, custom domains on the separate CDN zone, r2.dev off, bucket-scoped API tokens, response security headers, WAF custom + managed rules, rate limits, Bot Fight Mode, TLS ≥ 1.2/1.3, Always HTTPS, HSTS | `cloudflare/cloudflare ~> 5.0` |
| [`vercel/`](vercel/README.md) | Env vars (sensitive, write-only, per target), deployment protection for previews, automation bypass, Static IPs, Vercel Firewall (OWASP managed rules, admin allowlist, rate limits, probe blocking, IP blocks) | `vercel/vercel ~> 5.30` |

Resource schemas were checked against the provider docs at cloudflare v5.30.0, mongodbatlas v2.23.0 and vercel v5.30.1.
`terraform` was **not** available where these files were written, so they have never been through `terraform validate`
or `plan`. Run the commands below before the first apply.

## Apply order (per environment)

1. **vercel/** with `static_ip_regions` set → `terraform output static_egress_ips`.
2. **atlas/** with those IPs (as `/32`) in `ip_access_list` → outputs `mongodb_uri`, `runtime_tls_cert_key_pem_base64`, `project_id`.
3. **cloudflare/** with the same IPs in `app_egress_cidrs` → outputs `s3_endpoint`, `app_s3_access_key_id`, `app_s3_secret_access_key`, `game_origin`, `media_public_url`.
4. **vercel/** again, now with the secrets from steps 2 and 3 in `TF_VAR_secrets` (ephemeral) and `secrets_version` incremented.
5. Run `pnpm db:init` with `MONGODB_ADMIN_URI` (migration user), then `pnpm security:posture --target production --url https://<site> --remote`.

```bash
cd infra/terraform/<module>
terraform init -backend-config=backend.hcl     # backend.hcl is git-ignored (see infra/.gitignore)
terraform fmt -check && terraform validate
terraform plan -var-file=production.tfvars -out=tfplan
terraform apply tfplan
```

## Remote state (required)

State contains secrets: Atlas X.509 client certificates and the R2 token values. Vercel secrets are **not** stored,
because they are write-only (`value_wo`). Use the S3 backend (or HCP Terraform) with:

- SSE-KMS (a dedicated key), bucket versioning, Block Public Access, TLS-only bucket policy;
- `use_lockfile = true` for locking (Terraform ≥ 1.10);
- access restricted to the CI deploy role (GitHub OIDC → AWS, no static keys) plus a break-glass group;
- a separate state key and a separate bucket or prefix per environment.

## Immutability

- All changes go through PR → `plan` output reviewed → `apply` from CI. Nobody makes console changes. The daily
  `posture.yml` run detects drift against the security baseline.
- `prevent_destroy` is set on the Atlas cluster, and termination protection is on in production.
- Container deployments pin image **digests**, and only CI-signed images are admitted (`infra/k8s/policy`).

## Credentials needed (from your accounts)

| Module | Environment variables (never in tfvars) |
|---|---|
| atlas | `MONGODB_ATLAS_CLIENT_ID` / `MONGODB_ATLAS_CLIENT_SECRET` (service account, Project Owner for this project only) or `MONGODB_ATLAS_PUBLIC_KEY` / `MONGODB_ATLAS_PRIVATE_KEY`; AWS credentials for KMS/PrivateLink (OIDC role) |
| cloudflare | `CLOUDFLARE_API_TOKEN` (Zone: WAF/Transform Rules/Zone Settings/Bot Management edit on both zones, Account: R2 edit, User: API Tokens edit) |
| vercel | `VERCEL_API_TOKEN` (team-scoped) and `TF_VAR_secrets` (JSON from your secret manager) |

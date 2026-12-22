# Atlas module

The module covers: a project per environment with Data Explorer off, a dedicated cluster (M10+, 3 nodes), `minimum_enabled_tls_protocol`
TLS1_2/TLS1_3 and server-side JavaScript disabled. It turns on database auditing (authentication, failed
authorization, user/role/DDL changes), hourly/daily/weekly/monthly snapshots and continuous backup (PITR). Optional
extras are the Backup Compliance Policy (immutable backups), a customer-managed AWS KMS key (`kms_enabled`), the IP access
list from a variable (0.0.0.0/0 is refused in production) or AWS PrivateLink, and alerts.

**Users (no static passwords):**
- `runtime` has `readWrite` on `app_db_name` only and is scoped to this cluster. It authenticates with an Atlas-managed **X.509**
  certificate (`runtime_auth = "x509"`, the default; it works on Vercel through `MONGODB_TLS_CERT_KEY_PEM`) or with an **AWS IAM role**
  (`aws_iam`, for EKS IRSA or Vercel OIDC federation to AWS).
- `migration` has `readWrite` + `dbAdmin` on the app DB. It is used only by `db:init`, `security:rotate-keys` and
  `security:verify-audit` through `MONGODB_ADMIN_URI` (+ `MONGODB_ADMIN_TLS_CERT_KEY_PEM`). Its certificate is valid for 1 month.

**Wiring the outputs into the app:**
```bash
MONGODB_URI="$(terraform output -raw mongodb_uri)/?authSource=%24external&authMechanism=MONGODB-X509"
MONGODB_AUTH_MECHANISM=X509
MONGODB_TLS_CERT_KEY_PEM="$(terraform output -raw runtime_tls_cert_key_pem_base64)"   # pipe into the secret store
```
**Rotating a certificate:** `terraform apply -replace='mongodbatlas_x509_authentication_database_user.runtime[0]'`, then update
the secret and redeploy. Do this before `x509_months_until_expiration` runs out.

**Tier limits:** M0, Flex and serverless instances do not support auditing, customer KMS, a custom TLS minimum, PITR or private
endpoints. The tier validation requires a dedicated tier.

**Failed-login alerting:** Atlas has no failed-authentication metric. Failures go to the database audit log, and at the
app layer stream B's detection (`auth.login.failed` bursts) raises alerts. The alerts set up here are connection %,
scanned/returned ratio (scan storms) and project membership/role changes.

variable "team_id" {
  description = "Vercel team id (team_…)."
  type        = string
}

variable "project_id" {
  description = "Existing Vercel project id (prj_…). This module hardens an existing project; it does not create or own it."
  type        = string
}

# ---------------------------------------------------------------- environment variables

variable "config" {
  description = "Non-secret configuration per target, e.g. { production = { APP_ENV = \"production\", APP_URL = \"https://…\" }, preview = { APP_ENV = \"staging\", … } }."
  type        = map(map(string))
  default     = {}
  validation {
    condition     = alltrue([for t in keys(var.config) : contains(["production", "preview", "development"], t)])
    error_message = "Targets must be production, preview or development."
  }
}

variable "secret_keys" {
  description = "Names of secret variables per target (names are not secret). Values come from the ephemeral `secrets` variable."
  type        = map(set(string))
  default = {
    production = ["SESSION_SECRET", "SCORE_SIGNING_SECRET", "ANON_ID_SALT", "CRON_SECRET", "DATA_ENCRYPTION_KEYS", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "REDIS_URL", "MONGODB_URI", "MONGODB_TLS_CERT_KEY_PEM", "RESEND_API_KEY"]
    preview    = ["SESSION_SECRET", "SCORE_SIGNING_SECRET", "ANON_ID_SALT", "CRON_SECRET", "DATA_ENCRYPTION_KEYS", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "REDIS_URL", "MONGODB_URI", "MONGODB_TLS_CERT_KEY_PEM"]
  }
}

variable "secrets" {
  description = <<-EOT
    Secret values: { production = { SESSION_SECRET = "…" }, preview = { … } }. EPHEMERAL: never written
    to state or plan files. Supply via TF_VAR_secrets from a secret manager at apply time. Preview
    values MUST be generated separately from production (never copy a value between environments).
  EOT
  type        = map(map(string))
  sensitive   = true
  ephemeral   = true
}

variable "secrets_version" {
  description = "Increment to push new secret values (write-only arguments are only sent when this changes)."
  type        = number
  default     = 1
}

# ---------------------------------------------------------------- protection / network

variable "preview_protection" {
  description = "Vercel Authentication scope: prod_deployment_urls_and_all_previews (Standard Protection) or all."
  type        = string
  default     = "prod_deployment_urls_and_all_previews"
}

variable "static_ip_regions" {
  description = "Vercel Static IPs (egress) regions, e.g. [\"bom1\"]. Their IPs feed the Atlas ip_access_list and the R2 token IP condition. Empty = disabled (Pro add-on)."
  type        = set(string)
  default     = []
}

# ---------------------------------------------------------------- firewall

variable "admin_allowed_ips" {
  description = "If non-empty, /admin and /api/admin are denied for every other IP/CIDR at Vercel's edge."
  type        = list(string)
  default     = []
}

variable "admin_allowed_countries" {
  description = "If non-empty (ISO alpha-2), /admin and /api/admin are denied from other countries."
  type        = list(string)
  default     = []
}

variable "auth_rate_limit" {
  type    = object({ limit = number, window = number })
  default = { limit = 20, window = 60 }
}

variable "api_rate_limit" {
  type    = object({ limit = number, window = number })
  default = { limit = 600, window = 60 }
}

variable "blocked_ips" {
  description = "Permanently denied IPs/CIDRs (incident response). Map ip => note."
  type        = map(string)
  default     = {}
}

variable "hostname" {
  description = "Production hostname the IP blocks apply to."
  type        = string
}

variable "account_id" {
  description = "Cloudflare account id."
  type        = string
}

variable "environment" {
  type = string
  validation {
    condition     = contains(["production", "staging"], var.environment)
    error_message = "production or staging."
  }
}

variable "cdn_zone_id" {
  description = "Zone id of the SEPARATE registrable domain that serves games and media (e.g. blizzardverse-cdn.com)."
  type        = string
}

variable "cdn_zone_name" {
  description = "e.g. blizzardverse-cdn.com"
  type        = string
}

variable "game_hostname" {
  description = "GAME_ORIGIN host, e.g. play.blizzardverse-cdn.com (GAME_ORIGIN=https://<host>/games)."
  type        = string
}

variable "media_hostname" {
  description = "MEDIA_PUBLIC_URL host, e.g. media.blizzardverse-cdn.com (MEDIA_PUBLIC_URL=https://<host>/media)."
  type        = string
}

variable "app_origin" {
  description = "Site origin allowed to frame games, e.g. https://blizzardverse.com"
  type        = string
  validation {
    condition     = can(regex("^https://[^/]+$", var.app_origin))
    error_message = "https:// origin without path."
  }
}

variable "bucket_name" {
  description = "R2 bucket holding games/<packageId>/… and media/<yyyy>/<mm>/… (one bucket per environment, matching the app's storage contract)."
  type        = string
}

variable "bucket_location" {
  description = "R2 location hint: apac, eeur, enam, weur, wnam, oc."
  type        = string
  default     = "apac"
}

variable "game_csp" {
  description = "CSP applied to every response from the game host. frame-ancestors is appended from app_origin."
  type        = string
  default     = "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'"
}

# ---------------------------------------------------------------- site zone (optional)

variable "site_zone_id" {
  description = "Zone id of the site's domain, ONLY if the site is proxied (orange cloud) through Cloudflare. Vercel recommends against proxying; leave null and use the Vercel Firewall module instead."
  type        = string
  default     = null
}

variable "site_hostname" {
  type    = string
  default = null
}

variable "admin_allowed_cidrs" {
  description = "If non-empty, /admin and /api/admin are blocked at the edge for every other IP."
  type        = list(string)
  default     = []
}

variable "admin_allowed_countries" {
  description = "If non-empty (ISO-3166 alpha-2, e.g. [\"IN\"]), /admin is blocked from other countries."
  type        = list(string)
  default     = []
}

variable "auth_rate_limit" {
  description = "Edge rate limit for /api/auth/* per IP (in addition to the app's Redis limits). Free plan: period must be 10."
  type = object({
    requests_per_period = number
    period              = number
    mitigation_timeout  = number
  })
  default = { requests_per_period = 20, period = 60, mitigation_timeout = 600 }
}

variable "api_rate_limit" {
  description = "Edge rate limit for /api/v1/* per IP."
  type = object({
    requests_per_period = number
    period              = number
    mitigation_timeout  = number
  })
  default = { requests_per_period = 600, period = 60, mitigation_timeout = 60 }
}

# ---------------------------------------------------------------- plan-dependent features

variable "managed_waf_enabled" {
  description = "Cloudflare Managed Ruleset + OWASP Core Ruleset (Pro plan or higher)."
  type        = bool
  default     = true
}

variable "attack_score_challenge" {
  description = "Managed-challenge requests with a WAF attack score < 20 (Business/Enterprise). The legacy cf.threat_score field is deprecated and always 0, so it is not used."
  type        = bool
  default     = false
}

variable "bot_fight_mode" {
  description = "Bot Fight Mode (all plans). Note: it cannot be bypassed per path; disable if it blocks legitimate automation such as the posture workflow."
  type        = bool
  default     = true
}

# ---------------------------------------------------------------- R2 tokens

variable "r2_write_permission_group_id" {
  description = "Permission group id of \"Workers R2 Storage Bucket Item Write\". List ids: curl -H \"Authorization: Bearer $CLOUDFLARE_API_TOKEN\" https://api.cloudflare.com/client/v4/user/tokens/permission_groups"
  type        = string
}

variable "r2_read_permission_group_id" {
  description = "Permission group id of \"Workers R2 Storage Bucket Item Read\"."
  type        = string
}

variable "app_egress_cidrs" {
  description = "Optional: restrict the app's R2 write token to these source IPs (Vercel Secure Compute / NAT IPs)."
  type        = list(string)
  default     = []
}

variable "token_ttl_days" {
  description = "API tokens expire after this many days from the rotation anchor date (forces rotation)."
  type        = number
  default     = 90
}

variable "token_rotation_anchor" {
  description = "RFC3339 date the current tokens were (re)issued. Bump it and apply to rotate both tokens."
  type        = string
}

locals {
  cdn_hosts      = "{\"${var.game_hostname}\" \"${var.media_hostname}\"}"
  game_csp       = "${var.game_csp}; frame-ancestors ${var.app_origin}"
  token_expiry   = timeadd(var.token_rotation_anchor, "${var.token_ttl_days * 24}h")
  site_proxied   = var.site_zone_id != null
  bucket_r2_name = "com.cloudflare.edge.r2.bucket.${var.account_id}_default_${var.bucket_name}"

  admin_path       = "(starts_with(http.request.uri.path, \"/admin\") or starts_with(http.request.uri.path, \"/api/admin\"))"
  admin_ip_clause  = length(var.admin_allowed_cidrs) > 0 ? "not ip.src in {${join(" ", var.admin_allowed_cidrs)}}" : ""
  admin_geo_clause = length(var.admin_allowed_countries) > 0 ? "not ip.src.country in {${join(" ", [for c in var.admin_allowed_countries : "\"${upper(c)}\""])}}" : ""
  admin_deny       = compact([local.admin_ip_clause, local.admin_geo_clause])
}

# ================================================================ R2

resource "cloudflare_r2_bucket" "content" {
  account_id = var.account_id
  name       = var.bucket_name
  location   = var.bucket_location
}

# The r2.dev development URL would expose the whole bucket on a shared domain: keep it off.
resource "cloudflare_r2_managed_domain" "content" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.content.name
  enabled     = false
}

# Both hostnames front the same bucket; edge rules below confine each host to its prefix.
resource "cloudflare_r2_custom_domain" "game" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.content.name
  domain      = var.game_hostname
  zone_id     = var.cdn_zone_id
  enabled     = true
  min_tls     = "1.2"
}

resource "cloudflare_r2_custom_domain" "media" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.content.name
  domain      = var.media_hostname
  zone_id     = var.cdn_zone_id
  enabled     = true
  min_tls     = "1.2"
}

# Scoped credentials (micro-segmentation): the app gets object read/write on THIS bucket only;
# backups/verification get read-only. No account-wide R2 keys exist. R2 S3 credentials are
# derived from the token: access key id = token id, secret = SHA-256(token value).
resource "cloudflare_api_token" "app_rw" {
  name       = "bv-${var.environment}-r2-app-rw"
  expires_on = local.token_expiry

  policies = [{
    effect            = "allow"
    permission_groups = [{ id = var.r2_write_permission_group_id }]
    resources         = jsonencode({ (local.bucket_r2_name) = "*" })
  }]

  condition = length(var.app_egress_cidrs) > 0 ? { request_ip = { in = var.app_egress_cidrs } } : null
}

resource "cloudflare_api_token" "backup_ro" {
  name       = "bv-${var.environment}-r2-backup-ro"
  expires_on = local.token_expiry

  policies = [{
    effect            = "allow"
    permission_groups = [{ id = var.r2_read_permission_group_id }]
    resources         = jsonencode({ (local.bucket_r2_name) = "*" })
  }]
}

# ================================================================ CDN zone: TLS, HSTS, bots

resource "cloudflare_zone_setting" "cdn_ssl" {
  zone_id    = var.cdn_zone_id
  setting_id = "ssl"
  value      = "strict"
}

resource "cloudflare_zone_setting" "cdn_min_tls" {
  zone_id    = var.cdn_zone_id
  setting_id = "min_tls_version"
  value      = "1.2"
}

resource "cloudflare_zone_setting" "cdn_tls13" {
  zone_id    = var.cdn_zone_id
  setting_id = "tls_1_3"
  value      = "on"
}

resource "cloudflare_zone_setting" "cdn_always_https" {
  zone_id    = var.cdn_zone_id
  setting_id = "always_use_https"
  value      = "on"
}

resource "cloudflare_zone_setting" "cdn_hsts" {
  zone_id    = var.cdn_zone_id
  setting_id = "security_header"
  value = {
    strict_transport_security = {
      enabled            = true
      max_age            = 31536000
      include_subdomains = true
      preload            = true
      nosniff            = true
    }
  }
}

resource "cloudflare_bot_management" "cdn" {
  count      = var.bot_fight_mode ? 1 : 0
  zone_id    = var.cdn_zone_id
  fight_mode = true
}

# ================================================================ CDN zone: response headers

resource "cloudflare_ruleset" "cdn_headers" {
  zone_id     = var.cdn_zone_id
  name        = "bv-${var.environment}-cdn-response-headers"
  description = "Security headers for game and media hosts"
  kind        = "zone"
  phase       = "http_response_headers_transform"

  rules = [
    {
      description = "Game host: sandboxing CSP, nosniff, CORP, origin-keyed agent cluster"
      expression  = "http.host eq \"${var.game_hostname}\""
      action      = "rewrite"
      enabled     = true
      # The game document runs in an opaque origin (sandbox without allow-same-origin), so its own
      # script/asset loads are cross-origin: ACAO * (never with credentials) + CORP cross-origin.
      action_parameters = {
        headers = {
          "Content-Security-Policy"          = { operation = "set", value = local.game_csp }
          "X-Content-Type-Options"           = { operation = "set", value = "nosniff" }
          "Cross-Origin-Resource-Policy"     = { operation = "set", value = "cross-origin" }
          "Referrer-Policy"                  = { operation = "set", value = "no-referrer" }
          "Permissions-Policy"               = { operation = "set", value = "camera=(), microphone=(), geolocation=(), payment=(), usb=()" }
          "Origin-Agent-Cluster"             = { operation = "set", value = "?1" }
          "Access-Control-Allow-Origin"      = { operation = "set", value = "*" }
          "Access-Control-Allow-Credentials" = { operation = "remove" }
        }
      }
    },
    {
      description = "Media host: inert content (no scripts even if an HTML/SVG slipped in), nosniff, CORP cross-origin for <img>"
      expression  = "http.host eq \"${var.media_hostname}\""
      action      = "rewrite"
      enabled     = true
      action_parameters = {
        headers = {
          "Content-Security-Policy"      = { operation = "set", value = "default-src 'none'; img-src 'self'; style-src 'none'; sandbox; frame-ancestors 'none'" }
          "X-Content-Type-Options"       = { operation = "set", value = "nosniff" }
          "Cross-Origin-Resource-Policy" = { operation = "set", value = "cross-origin" }
          "Referrer-Policy"              = { operation = "set", value = "no-referrer" }
        }
      }
    },
  ]
}

# ================================================================ CDN zone: WAF custom rules

resource "cloudflare_ruleset" "cdn_firewall" {
  zone_id     = var.cdn_zone_id
  name        = "bv-${var.environment}-cdn-firewall"
  description = "Read-only CDN: GET/HEAD only, each host confined to its prefix"
  kind        = "zone"
  phase       = "http_request_firewall_custom"

  rules = concat(
    [
      {
        description = "Block every method except GET/HEAD/OPTIONS on CDN hosts"
        expression  = "(http.host in ${local.cdn_hosts} and not http.request.method in {\"GET\" \"HEAD\" \"OPTIONS\"})"
        action      = "block"
        enabled     = true
      },
      {
        description = "Game host serves only /games/*"
        expression  = "(http.host eq \"${var.game_hostname}\" and not starts_with(http.request.uri.path, \"/games/\"))"
        action      = "block"
        enabled     = true
      },
      {
        description = "Media host serves only /media/*"
        expression  = "(http.host eq \"${var.media_hostname}\" and not starts_with(http.request.uri.path, \"/media/\"))"
        action      = "block"
        enabled     = true
      },
      {
        description = "No S3 API query strings on public hosts (listing/versioning probes)"
        expression  = "(http.host in ${local.cdn_hosts} and (http.request.uri.query contains \"list-type\" or http.request.uri.query contains \"versions\" or http.request.uri.query contains \"uploads\"))"
        action      = "block"
        enabled     = true
      },
    ],
    var.attack_score_challenge ? [{
      description = "Challenge likely attacks (WAF attack score)"
      expression  = "(http.host in ${local.cdn_hosts} and cf.waf.score lt 20)"
      action      = "managed_challenge"
      enabled     = true
    }] : [],
  )
}

resource "cloudflare_ruleset" "cdn_managed" {
  count       = var.managed_waf_enabled ? 1 : 0
  zone_id     = var.cdn_zone_id
  name        = "bv-${var.environment}-cdn-managed-waf"
  description = "Cloudflare Managed + OWASP Core"
  kind        = "zone"
  phase       = "http_request_firewall_managed"

  rules = [
    {
      description       = "Cloudflare Managed Ruleset"
      expression        = "true"
      action            = "execute"
      enabled           = true
      action_parameters = { id = "efb7b8c949ac4650a09736fc376e9aee" }
    },
    {
      description       = "Cloudflare OWASP Core Ruleset"
      expression        = "true"
      action            = "execute"
      enabled           = true
      action_parameters = { id = "4814384a9e5d4991b9815dcfc25d2f1f" }
    },
  ]
}

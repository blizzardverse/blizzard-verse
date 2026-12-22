# Edge layer for the SITE zone, created only when the site is proxied through Cloudflare
# (site_zone_id set). On plain Vercel, use ../vercel (Vercel Firewall) instead: Vercel
# discourages placing a second reverse proxy in front of it (it breaks its own DDoS
# mitigation, caching and client-IP detection unless TRUSTED_PROXY_HOPS is adjusted).

resource "cloudflare_zone_setting" "site_ssl" {
  count      = local.site_proxied ? 1 : 0
  zone_id    = var.site_zone_id
  setting_id = "ssl"
  value      = "strict"
}

resource "cloudflare_zone_setting" "site_min_tls" {
  count      = local.site_proxied ? 1 : 0
  zone_id    = var.site_zone_id
  setting_id = "min_tls_version"
  value      = "1.2"
}

resource "cloudflare_zone_setting" "site_tls13" {
  count      = local.site_proxied ? 1 : 0
  zone_id    = var.site_zone_id
  setting_id = "tls_1_3"
  value      = "on"
}

resource "cloudflare_zone_setting" "site_always_https" {
  count      = local.site_proxied ? 1 : 0
  zone_id    = var.site_zone_id
  setting_id = "always_use_https"
  value      = "on"
}

resource "cloudflare_zone_setting" "site_hsts" {
  count      = local.site_proxied ? 1 : 0
  zone_id    = var.site_zone_id
  setting_id = "security_header"
  value = {
    strict_transport_security = {
      enabled            = true
      max_age            = 63072000
      include_subdomains = true
      preload            = true
      nosniff            = true
    }
  }
}

resource "cloudflare_bot_management" "site" {
  count      = local.site_proxied && var.bot_fight_mode ? 1 : 0
  zone_id    = var.site_zone_id
  fight_mode = true
}

resource "cloudflare_ruleset" "site_firewall" {
  count       = local.site_proxied ? 1 : 0
  zone_id     = var.site_zone_id
  name        = "bv-${var.environment}-site-firewall"
  description = "Admin allowlist, method sanity, attack-score challenge"
  kind        = "zone"
  phase       = "http_request_firewall_custom"

  rules = concat(
    length(local.admin_deny) > 0 ? [{
      description = "Block /admin and /api/admin outside the allowlisted IPs/countries"
      expression  = "(http.host eq \"${var.site_hostname}\" and ${local.admin_path} and (${join(" or ", local.admin_deny)}))"
      action      = "block"
      enabled     = true
    }] : [],
    [{
      description = "Block unexpected HTTP methods"
      expression  = "(http.host eq \"${var.site_hostname}\" and not http.request.method in {\"GET\" \"HEAD\" \"POST\" \"PUT\" \"PATCH\" \"DELETE\" \"OPTIONS\"})"
      action      = "block"
      enabled     = true
    }],
    var.attack_score_challenge ? [{
      description = "Challenge likely attacks (WAF attack score)"
      expression  = "(http.host eq \"${var.site_hostname}\" and cf.waf.score lt 20)"
      action      = "managed_challenge"
      enabled     = true
    }] : [],
  )
}

resource "cloudflare_ruleset" "site_ratelimit" {
  count       = local.site_proxied ? 1 : 0
  zone_id     = var.site_zone_id
  name        = "bv-${var.environment}-site-ratelimit"
  description = "Edge rate limits in front of the app's own Redis limits"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [
    {
      description = "Auth endpoints per IP"
      expression  = "(http.host eq \"${var.site_hostname}\" and starts_with(http.request.uri.path, \"/api/auth/\"))"
      action      = "block"
      enabled     = true
      ratelimit = {
        characteristics     = ["cf.colo.id", "ip.src"]
        period              = var.auth_rate_limit.period
        requests_per_period = var.auth_rate_limit.requests_per_period
        mitigation_timeout  = var.auth_rate_limit.mitigation_timeout
      }
    },
    {
      description = "Public API per IP"
      expression  = "(http.host eq \"${var.site_hostname}\" and starts_with(http.request.uri.path, \"/api/v1/\"))"
      action      = "block"
      enabled     = true
      ratelimit = {
        characteristics     = ["cf.colo.id", "ip.src"]
        period              = var.api_rate_limit.period
        requests_per_period = var.api_rate_limit.requests_per_period
        mitigation_timeout  = var.api_rate_limit.mitigation_timeout
      }
    },
  ]
}

resource "cloudflare_ruleset" "site_managed" {
  count       = local.site_proxied && var.managed_waf_enabled ? 1 : 0
  zone_id     = var.site_zone_id
  name        = "bv-${var.environment}-site-managed-waf"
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

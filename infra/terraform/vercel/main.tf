locals {
  config_entries = merge([
    for target, vars in var.config : { for k, v in vars : "${target}/${k}" => { target = target, key = k, value = v } }
  ]...)
  secret_entries = merge([
    for target, keys in var.secret_keys : { for k in keys : "${target}/${k}" => { target = target, key = k } }
  ]...)
  admin_paths = ["/admin", "/api/admin"]
}

# ---------------------------------------------------------------- environment variables

resource "vercel_project_environment_variable" "config" {
  for_each   = local.config_entries
  project_id = var.project_id
  key        = each.value.key
  value      = each.value.value
  target     = [each.value.target]
  sensitive  = false
  comment    = "managed by infra/terraform/vercel (non-secret)"
}

# Sensitive = cannot be read back via API/dashboard. value_wo = never stored in Terraform state.
# One value per environment: production and preview secrets are separate entries.
resource "vercel_project_environment_variable" "secret" {
  for_each         = local.secret_entries
  project_id       = var.project_id
  key              = each.value.key
  value_wo         = var.secrets[each.value.target][each.value.key]
  value_wo_version = var.secrets_version
  target           = [each.value.target]
  sensitive        = true
  comment          = "managed by infra/terraform/vercel (secret, write-only)"
}

# ---------------------------------------------------------------- deployment protection

resource "vercel_project_deployment_protection" "this" {
  project_id = var.project_id

  # Previews (and production *.vercel.app deployment URLs) require a Vercel login with team access.
  vercel_authentication = {
    deployment_type = var.preview_protection
  }
}

# Automation bypass for ZAP / e2e against protected previews. Exposed to deployments as
# VERCEL_AUTOMATION_BYPASS_SECRET; store the output as the GitHub secret of the same name.
resource "vercel_project_protection_bypass" "automation" {
  project_id = var.project_id
  note       = "CI: ZAP baseline + e2e on previews"
}

# ---------------------------------------------------------------- static egress IPs

resource "vercel_project_static_ips" "this" {
  count      = length(var.static_ip_regions) > 0 ? 1 : 0
  project_id = var.project_id
  regions    = var.static_ip_regions
}

# ---------------------------------------------------------------- firewall (WAF)

resource "vercel_firewall_config" "this" {
  project_id = var.project_id
  enabled    = true

  managed_rulesets {
    owasp {
      xss  = { action = "deny", active = true }
      sqli = { action = "deny", active = true }
      rce  = { action = "deny", active = true }
      lfi  = { action = "deny", active = true }
      rfi  = { action = "deny", active = true }
      gen  = { action = "deny", active = true }
      sf   = { action = "deny", active = true }
      sd   = { action = "log", active = true }
      php  = { action = "deny", active = true }
      java = { action = "deny", active = true }
      ma   = { action = "log", active = true }
    }

    bot_protection {
      action = "challenge"
      active = true
    }

    ai_bots {
      active        = true
      ai_crawlers   = { action = "deny" }
      ai_assistants = { action = "log" }
    }
  }

  rules {
    dynamic "rule" {
      for_each = length(var.admin_allowed_ips) > 0 ? [1] : []
      content {
        name        = "Admin: IP allowlist"
        description = "Deny /admin and /api/admin from IPs outside admin_allowed_ips"
        # Condition groups are ORed; conditions inside a group are ANDed.
        condition_group = [for p in local.admin_paths : {
          conditions = [
            { type = "path", op = "pre", value = p },
            { type = "ip_address", op = "inc", values = var.admin_allowed_ips, neg = true },
          ]
        }]
        action = {
          action = "deny"
        }
      }
    }

    dynamic "rule" {
      for_each = length(var.admin_allowed_countries) > 0 ? [1] : []
      content {
        name        = "Admin: country allowlist"
        description = "Deny /admin and /api/admin outside admin_allowed_countries"
        condition_group = [for p in local.admin_paths : {
          conditions = [
            { type = "path", op = "pre", value = p },
            { type = "geo_country", op = "inc", values = [for c in var.admin_allowed_countries : upper(c)], neg = true },
          ]
        }]
        action = {
          action = "deny"
        }
      }
    }

    rule {
      name        = "Rate limit: auth"
      description = "Per-IP limit on /api/auth/* (the app also enforces Redis limits per IP and per account)"
      condition_group = [{
        conditions = [{ type = "path", op = "pre", value = "/api/auth/" }]
      }]
      action = {
        action = "rate_limit"
        rate_limit = {
          limit  = var.auth_rate_limit.limit
          window = var.auth_rate_limit.window
          keys   = ["ip"]
          algo   = "fixed_window"
          action = "deny"
        }
        action_duration = "10m"
      }
    }

    rule {
      name        = "Rate limit: public API"
      description = "Per-IP limit on /api/v1/*"
      condition_group = [{
        conditions = [{ type = "path", op = "pre", value = "/api/v1/" }]
      }]
      action = {
        action = "rate_limit"
        rate_limit = {
          limit  = var.api_rate_limit.limit
          window = var.api_rate_limit.window
          keys   = ["ip"]
          algo   = "fixed_window"
          action = "deny"
        }
        action_duration = "1m"
      }
    }

    rule {
      name        = "Block secret/source probes"
      description = "Requests for dotfiles, VCS metadata and server bundles never have a legitimate use"
      condition_group = [{
        conditions = [{ type = "path", op = "re", value = "^/(\\.env|\\.git/|\\.next/server/|server\\.js$|next\\.config\\.)" }]
      }]
      action = {
        action          = "deny"
        action_duration = "1h"
      }
    }
  }

  ip_rules {
    dynamic "rule" {
      for_each = var.blocked_ips
      content {
        action   = "deny"
        ip       = rule.key
        hostname = var.hostname
        notes    = rule.value
      }
    }
  }
}

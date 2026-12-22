output "static_egress_ips" {
  description = "Egress IPs by region: feed into infra/terraform/atlas ip_access_list and cloudflare app_egress_cidrs (as /32)."
  value       = length(var.static_ip_regions) > 0 ? vercel_project_static_ips.this[0].ip_addresses : {}
}

output "automation_bypass_secret" {
  description = "Store as GitHub Actions secret VERCEL_AUTOMATION_BYPASS_SECRET (zap.yml)."
  value       = vercel_project_protection_bypass.automation.secret
  sensitive   = true
}

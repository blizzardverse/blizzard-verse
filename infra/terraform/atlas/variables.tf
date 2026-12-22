variable "atlas_org_id" {
  description = "Atlas organisation id (Organization Settings)."
  type        = string
}

variable "project_name" {
  description = "Atlas project name, one project PER ENVIRONMENT (e.g. blizzardverse-prod, blizzardverse-staging)."
  type        = string
}

variable "environment" {
  description = "production | staging. Used in names and to forbid weak settings in production."
  type        = string
  validation {
    condition     = contains(["production", "staging"], var.environment)
    error_message = "environment must be production or staging."
  }
}

variable "cluster_name" {
  type    = string
  default = "bv-main"
}

variable "instance_size" {
  description = "Dedicated tier (M10+). Shared/Flex tiers do NOT support customer KMS, database auditing, custom TLS minimum, X.509 scoping or continuous backup/PITR."
  type        = string
  default     = "M10"
  validation {
    condition     = can(regex("^M([1-9][0-9]+)$", var.instance_size))
    error_message = "Use a dedicated tier (M10 or larger)."
  }
}

variable "cloud_provider" {
  type    = string
  default = "AWS"
}

variable "region" {
  description = "Atlas region name, e.g. AP_SOUTH_1 (Mumbai) or US_EAST_1. Co-locate with the app (Vercel function region / cluster)."
  type        = string
  default     = "AP_SOUTH_1"
}

variable "mongodb_major_version" {
  type    = string
  default = "8.0"
}

variable "app_db_name" {
  description = "Application database (MONGODB_DB)."
  type        = string
  default     = "blizzardverse"
}

variable "min_tls_version" {
  description = "TLS1_2 or TLS1_3."
  type        = string
  default     = "TLS1_2"
  validation {
    condition     = contains(["TLS1_2", "TLS1_3"], var.min_tls_version)
    error_message = "Minimum TLS must be TLS1_2 or TLS1_3."
  }
}

# ---------------------------------------------------------------- network access

variable "ip_access_list" {
  description = <<-EOT
    CIDRs allowed to reach the cluster. Vercel: the static egress IPs of Vercel Secure Compute
    (Enterprise) for this project/region. Self-host: NAT gateway IPs. Operators: office/VPN /32s.
    0.0.0.0/0 is rejected unless allow_anywhere = true (and never in production).
  EOT
  type = map(string) # cidr => comment
  default = {}
  validation {
    condition     = alltrue([for c in keys(var.ip_access_list) : can(cidrhost(c, 0))])
    error_message = "Every key must be a CIDR (use /32 for single hosts)."
  }
}

variable "allow_anywhere" {
  description = "Escape hatch for Vercel WITHOUT Secure Compute: adds 0.0.0.0/0. Compensating controls are then mandatory (X.509/IAM auth, no passwords, auditing). Refused for production."
  type        = bool
  default     = false
}

variable "private_endpoint" {
  description = "Self-hosted path in AWS: create an Atlas PrivateLink endpoint + interface VPC endpoint (traffic never leaves AWS; combine with an EMPTY ip_access_list)."
  type = object({
    enabled            = bool
    vpc_id             = optional(string)
    subnet_ids         = optional(list(string), [])
    security_group_ids = optional(list(string), [])
  })
  default = { enabled = false }
}

# ---------------------------------------------------------------- identities

variable "runtime_auth" {
  description = "Passwordless auth for the app's runtime user: x509 (Atlas-managed client certificate, works on Vercel via MONGODB_TLS_CERT_KEY_PEM) or aws_iam (MONGODB-AWS with an IAM role: EKS IRSA or Vercel OIDC federation)."
  type        = string
  default     = "x509"
  validation {
    condition     = contains(["x509", "aws_iam"], var.runtime_auth)
    error_message = "runtime_auth must be x509 or aws_iam."
  }
}

variable "runtime_iam_role_arn" {
  description = "aws_iam only: ARN of the IAM role the app assumes (becomes the Atlas username)."
  type        = string
  default     = null
}

variable "migration_iam_role_arn" {
  description = "aws_iam only: ARN of the IAM role used by CI/operators for db:init and key rotation."
  type        = string
  default     = null
}

variable "x509_months_until_expiration" {
  description = "Validity of Atlas-managed client certificates (short-lived; re-apply to rotate)."
  type        = number
  default     = 3
  validation {
    condition     = var.x509_months_until_expiration >= 1 && var.x509_months_until_expiration <= 24
    error_message = "Between 1 and 24 months."
  }
}

# ---------------------------------------------------------------- encryption at rest

variable "kms_enabled" {
  description = "Customer-managed AWS KMS key for Atlas encryption at rest (cluster provider must be AWS)."
  type        = bool
  default     = false
}

variable "aws_region" {
  description = "AWS region for the KMS key / PrivateLink (e.g. ap-south-1)."
  type        = string
  default     = "ap-south-1"
}

# ---------------------------------------------------------------- backups / alerts

variable "backup_restore_window_days" {
  description = "Continuous backup (PITR) window."
  type        = number
  default     = 7
}

variable "backup_compliance_policy" {
  description = "Enable the Backup Compliance Policy (immutable backups that even project owners cannot delete). Hard to undo: requires MongoDB support to disable."
  type        = bool
  default     = false
}

variable "backup_compliance_contact_email" {
  description = "Required when backup_compliance_policy = true (authorised contact recorded by Atlas)."
  type        = string
  default     = null
}

variable "backup_compliance_contact_name" {
  type    = string
  default = null
}

variable "alert_email" {
  description = "Mailbox for Atlas security alerts (in addition to project owners). Set it; never commit personal addresses to git (use TF_VAR_alert_email)."
  type        = string
  default     = null
}

variable "alert_webhook_url" {
  description = "Optional webhook (Slack/PagerDuty-compatible) for Atlas alerts."
  type        = string
  default     = null
  sensitive   = true
}

variable "connection_alert_threshold_percent" {
  description = "Alert when connections exceed this % of the tier limit (spike / pool leak / abuse)."
  type        = number
  default     = 80
}

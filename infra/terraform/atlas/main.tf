locals {
  aws_needed = var.kms_enabled || var.private_endpoint.enabled
  access_list = merge(
    var.ip_access_list,
    var.allow_anywhere ? { "0.0.0.0/0" = "allow_anywhere=true (compensating controls: passwordless auth + auditing)" } : {},
  )
  tags = {
    app         = "blizzardverse"
    environment = var.environment
    managed_by  = "terraform"
  }
  runtime_username   = var.runtime_auth == "x509" ? "bv-runtime-${var.environment}" : var.runtime_iam_role_arn
  migration_username = var.runtime_auth == "x509" ? "bv-migration-${var.environment}" : var.migration_iam_role_arn
}

# Guardrails evaluated at plan time.
resource "terraform_data" "guardrails" {
  input = var.environment

  lifecycle {
    precondition {
      condition     = !(var.allow_anywhere && var.environment == "production")
      error_message = "allow_anywhere (0.0.0.0/0) is refused for production: use Vercel Secure Compute static IPs or a private endpoint."
    }
    precondition {
      condition     = !contains(keys(var.ip_access_list), "0.0.0.0/0") && !contains(keys(var.ip_access_list), "::/0")
      error_message = "Do not put 0.0.0.0/0 in ip_access_list; use allow_anywhere (staging only) so the exception is explicit."
    }
    precondition {
      condition     = var.runtime_auth != "aws_iam" || (var.runtime_iam_role_arn != null && var.migration_iam_role_arn != null)
      error_message = "runtime_auth = aws_iam requires runtime_iam_role_arn and migration_iam_role_arn."
    }
    precondition {
      condition     = !var.kms_enabled || var.cloud_provider == "AWS"
      error_message = "This module's KMS variant is AWS KMS; the cluster must run on AWS."
    }
    precondition {
      condition     = !var.backup_compliance_policy || (var.backup_compliance_contact_email != null && var.backup_compliance_contact_name != null)
      error_message = "backup_compliance_policy needs backup_compliance_contact_email and backup_compliance_contact_name."
    }
  }
}

# ---------------------------------------------------------------- project (one per environment)

resource "mongodbatlas_project" "this" {
  name   = var.project_name
  org_id = var.atlas_org_id

  # DLP: no browsing/editing documents from the Atlas UI; data access goes through the app
  # or audited database users only.
  is_data_explorer_enabled = false

  tags = local.tags
}

resource "mongodbatlas_project_ip_access_list" "this" {
  for_each   = local.access_list
  project_id = mongodbatlas_project.this.id
  cidr_block = each.key
  comment    = each.value
}

# ---------------------------------------------------------------- encryption at rest (customer KMS)

resource "mongodbatlas_cloud_provider_access_setup" "kms" {
  count         = var.kms_enabled ? 1 : 0
  project_id    = mongodbatlas_project.this.id
  provider_name = "AWS"
}

resource "aws_kms_key" "atlas" {
  count                   = var.kms_enabled ? 1 : 0
  description             = "Atlas encryption at rest (${var.project_name})"
  enable_key_rotation     = true
  rotation_period_in_days = 90
  deletion_window_in_days = 30
  tags                    = local.tags
}

resource "aws_iam_role" "atlas_kms" {
  count = var.kms_enabled ? 1 : 0
  name  = "atlas-kms-${var.environment}"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { AWS = mongodbatlas_cloud_provider_access_setup.kms[0].aws_config[0].atlas_aws_account_arn }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "sts:ExternalId" = mongodbatlas_cloud_provider_access_setup.kms[0].aws_config[0].atlas_assumed_role_external_id } }
    }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "atlas_kms" {
  count = var.kms_enabled ? 1 : 0
  name  = "atlas-kms-use"
  role  = aws_iam_role.atlas_kms[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["kms:Encrypt", "kms:Decrypt", "kms:DescribeKey"]
      Resource = aws_kms_key.atlas[0].arn
    }]
  })
}

resource "mongodbatlas_cloud_provider_access_authorization" "kms" {
  count      = var.kms_enabled ? 1 : 0
  project_id = mongodbatlas_project.this.id
  role_id    = mongodbatlas_cloud_provider_access_setup.kms[0].role_id

  aws {
    iam_assumed_role_arn = aws_iam_role.atlas_kms[0].arn
  }

  depends_on = [aws_iam_role_policy.atlas_kms]
}

resource "mongodbatlas_encryption_at_rest" "this" {
  count      = var.kms_enabled ? 1 : 0
  project_id = mongodbatlas_project.this.id

  aws_kms_config {
    enabled                = true
    customer_master_key_id = aws_kms_key.atlas[0].key_id
    region                 = upper(replace(var.aws_region, "-", "_"))
    role_id                = mongodbatlas_cloud_provider_access_authorization.kms[0].role_id
  }
}

# ---------------------------------------------------------------- cluster

resource "mongodbatlas_advanced_cluster" "this" {
  project_id                     = mongodbatlas_project.this.id
  name                           = var.cluster_name
  cluster_type                   = "REPLICASET"
  mongo_db_major_version         = var.mongodb_major_version
  backup_enabled                 = true
  pit_enabled                    = true
  termination_protection_enabled = var.environment == "production"
  encryption_at_rest_provider    = var.kms_enabled ? "AWS" : "NONE"

  replication_specs = [{
    region_configs = [{
      provider_name = var.cloud_provider
      region_name   = var.region
      priority      = 7
      electable_specs = {
        instance_size = var.instance_size
        node_count    = 3
      }
      auto_scaling = {
        disk_gb_enabled = true
      }
    }]
  }]

  advanced_configuration = {
    minimum_enabled_tls_protocol = var.min_tls_version
    # Server-side JavaScript off: no $where / $function / mapReduce JS (injection surface).
    javascript_enabled = false
  }

  tags = local.tags

  depends_on = [mongodbatlas_encryption_at_rest.this, terraform_data.guardrails]

  lifecycle {
    prevent_destroy = true
  }
}

# ---------------------------------------------------------------- backups / PITR

resource "mongodbatlas_cloud_backup_schedule" "this" {
  project_id   = mongodbatlas_project.this.id
  cluster_name = mongodbatlas_advanced_cluster.this.name

  reference_hour_of_day    = 21 # UTC (≈ 02:30 IST, low traffic)
  reference_minute_of_hour = 30
  restore_window_days      = var.backup_restore_window_days

  policy_item_hourly {
    frequency_interval = 6
    retention_unit     = "days"
    retention_value    = 7
  }
  policy_item_daily {
    frequency_interval = 1
    retention_unit     = "days"
    retention_value    = 14
  }
  policy_item_weekly {
    frequency_interval = 7 # Sunday
    retention_unit     = "weeks"
    retention_value    = 8
  }
  policy_item_monthly {
    frequency_interval = 40 # last day of month
    retention_unit     = "months"
    retention_value    = 12
  }
}

resource "mongodbatlas_backup_compliance_policy" "this" {
  count                      = var.backup_compliance_policy ? 1 : 0
  project_id                 = mongodbatlas_project.this.id
  authorized_email           = var.backup_compliance_contact_email
  authorized_user_first_name = split(" ", var.backup_compliance_contact_name)[0]
  authorized_user_last_name  = try(split(" ", var.backup_compliance_contact_name)[1], "-")
  copy_protection_enabled    = true
  pit_enabled                = true
  encryption_at_rest_enabled = var.kms_enabled
  restore_window_days        = var.backup_restore_window_days

  on_demand_policy_item {
    frequency_interval = 0
    retention_unit     = "days"
    retention_value    = 7
  }
  policy_item_daily {
    frequency_interval = 1
    retention_unit     = "days"
    retention_value    = 7
  }

  depends_on = [mongodbatlas_cloud_backup_schedule.this]
}

# ---------------------------------------------------------------- database auditing

resource "mongodbatlas_auditing" "this" {
  project_id                  = mongodbatlas_project.this.id
  enabled                     = true
  audit_authorization_success = false
  # Authentication attempts (success + failure), failed authorization, user/role/schema changes.
  audit_filter = jsonencode({
    "$or" = [
      { atype = "authenticate" },
      { atype = "authCheck", "param.command" = { "$in" = ["find", "insert", "update", "delete", "aggregate", "dropDatabase", "drop"] }, result = { "$ne" = 0 } },
      { atype = { "$in" = ["createUser", "dropUser", "updateUser", "grantRolesToUser", "revokeRolesFromUser", "createRole", "dropRole", "updateRole", "dropDatabase", "dropCollection", "createIndex", "dropIndex", "renameCollection"] } },
    ]
  })
}

# ---------------------------------------------------------------- database users (no static passwords)

resource "mongodbatlas_database_user" "runtime" {
  project_id         = mongodbatlas_project.this.id
  auth_database_name = "$external"
  username           = local.runtime_username
  x509_type          = var.runtime_auth == "x509" ? "MANAGED" : "NONE"
  aws_iam_type       = var.runtime_auth == "aws_iam" ? "ROLE" : "NONE"

  # Least privilege: CRUD on the application database only. No dbAdmin, no other DBs.
  roles {
    role_name     = "readWrite"
    database_name = var.app_db_name
  }

  scopes {
    name = mongodbatlas_advanced_cluster.this.name
    type = "CLUSTER"
  }

  labels {
    key   = "purpose"
    value = "web-runtime"
  }
}

# Separate identity for db:init (indexes, collMod), key rotation and audit verification.
# Used only from CI/operator machines (MONGODB_ADMIN_URI), never by the web runtime.
resource "mongodbatlas_database_user" "migration" {
  project_id         = mongodbatlas_project.this.id
  auth_database_name = "$external"
  username           = local.migration_username
  x509_type          = var.runtime_auth == "x509" ? "MANAGED" : "NONE"
  aws_iam_type       = var.runtime_auth == "aws_iam" ? "ROLE" : "NONE"

  roles {
    role_name     = "readWrite"
    database_name = var.app_db_name
  }
  roles {
    role_name     = "dbAdmin"
    database_name = var.app_db_name
  }

  scopes {
    name = mongodbatlas_advanced_cluster.this.name
    type = "CLUSTER"
  }

  labels {
    key   = "purpose"
    value = "migration"
  }
}

# Atlas-managed, short-lived client certificates. The certificate + private key land in
# Terraform state (encrypted remote state is mandatory). Rotate with:
#   terraform apply -replace='mongodbatlas_x509_authentication_database_user.runtime[0]'
resource "mongodbatlas_x509_authentication_database_user" "runtime" {
  count                   = var.runtime_auth == "x509" ? 1 : 0
  project_id              = mongodbatlas_project.this.id
  username                = mongodbatlas_database_user.runtime.username
  months_until_expiration = var.x509_months_until_expiration
}

resource "mongodbatlas_x509_authentication_database_user" "migration" {
  count                   = var.runtime_auth == "x509" ? 1 : 0
  project_id              = mongodbatlas_project.this.id
  username                = mongodbatlas_database_user.migration.username
  months_until_expiration = 1
}

# ---------------------------------------------------------------- private endpoint (self-hosted AWS path)

resource "mongodbatlas_privatelink_endpoint" "this" {
  count         = var.private_endpoint.enabled ? 1 : 0
  project_id    = mongodbatlas_project.this.id
  provider_name = "AWS"
  region        = var.aws_region
}

resource "aws_vpc_endpoint" "atlas" {
  count              = var.private_endpoint.enabled ? 1 : 0
  vpc_id             = var.private_endpoint.vpc_id
  service_name       = mongodbatlas_privatelink_endpoint.this[0].endpoint_service_name
  vpc_endpoint_type  = "Interface"
  subnet_ids         = var.private_endpoint.subnet_ids
  security_group_ids = var.private_endpoint.security_group_ids
  tags               = local.tags
}

resource "mongodbatlas_privatelink_endpoint_service" "this" {
  count               = var.private_endpoint.enabled ? 1 : 0
  project_id          = mongodbatlas_project.this.id
  private_link_id     = mongodbatlas_privatelink_endpoint.this[0].private_link_id
  endpoint_service_id = aws_vpc_endpoint.atlas[0].id
  provider_name       = "AWS"
}

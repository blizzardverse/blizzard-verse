output "project_id" {
  description = "Atlas project id (ATLAS_PROJECT_ID for `pnpm security:posture --remote`)."
  value       = mongodbatlas_project.this.id
}

output "cluster_name" {
  value = mongodbatlas_advanced_cluster.this.name
}

output "mongodb_uri" {
  description = "MONGODB_URI without credentials. Pair with MONGODB_AUTH_MECHANISM=X509 (+ MONGODB_TLS_CERT_KEY_PEM) or AWS_IAM."
  value       = mongodbatlas_advanced_cluster.this.connection_strings.standard_srv
}

output "private_mongodb_uri" {
  description = "PrivateLink SRV string (private endpoint path only)."
  value       = var.private_endpoint.enabled ? try(mongodbatlas_advanced_cluster.this.connection_strings.private_endpoint[0].srv_connection_string, null) : null
}

output "runtime_username" {
  value = mongodbatlas_database_user.runtime.username
}

output "migration_username" {
  value = mongodbatlas_database_user.migration.username
}

output "runtime_tls_cert_key_pem_base64" {
  description = "Value for MONGODB_TLS_CERT_KEY_PEM in the web runtime (x509 only). Read with `terraform output -raw` straight into the secret store; never paste into chat/tickets."
  value       = var.runtime_auth == "x509" ? base64encode(mongodbatlas_x509_authentication_database_user.runtime[0].current_certificate) : null
  sensitive   = true
}

output "migration_tls_cert_key_pem_base64" {
  description = "Client certificate for MONGODB_ADMIN_URI jobs (x509 only, 1-month validity)."
  value       = var.runtime_auth == "x509" ? base64encode(mongodbatlas_x509_authentication_database_user.migration[0].current_certificate) : null
  sensitive   = true
}

output "kms_key_arn" {
  value = var.kms_enabled ? aws_kms_key.atlas[0].arn : null
}

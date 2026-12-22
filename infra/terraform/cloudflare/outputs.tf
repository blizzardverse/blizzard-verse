output "bucket_name" {
  value = cloudflare_r2_bucket.content.name
}

output "s3_endpoint" {
  description = "S3_ENDPOINT for the app."
  value       = "https://${var.account_id}.r2.cloudflarestorage.com"
}

output "game_origin" {
  description = "GAME_ORIGIN for the app."
  value       = "https://${var.game_hostname}/games"
}

output "media_public_url" {
  description = "MEDIA_PUBLIC_URL for the app."
  value       = "https://${var.media_hostname}/media"
}

output "app_s3_access_key_id" {
  description = "S3_ACCESS_KEY_ID (bucket-scoped read/write token id)."
  value       = cloudflare_api_token.app_rw.id
}

output "app_s3_secret_access_key" {
  description = "S3_SECRET_ACCESS_KEY = SHA-256 of the token value. Pipe straight into the secret store (terraform output -raw)."
  value       = sha256(cloudflare_api_token.app_rw.value)
  sensitive   = true
}

output "backup_s3_access_key_id" {
  value = cloudflare_api_token.backup_ro.id
}

output "backup_s3_secret_access_key" {
  value     = sha256(cloudflare_api_token.backup_ro.value)
  sensitive = true
}

output "tokens_expire_on" {
  value = local.token_expiry
}

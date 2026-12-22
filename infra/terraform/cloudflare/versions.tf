terraform {
  required_version = ">= 1.10.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }

  # Encrypted, locked remote state (see ../README.md). State holds the R2 API token values.
  backend "s3" {}
}

provider "cloudflare" {
  # CLOUDFLARE_API_TOKEN from the environment: a token with Zone:Edit (WAF, Transform Rules,
  # Zone Settings, Bot Management) on the two zones + Account: R2 Edit + API Tokens Edit.
  # Use it only from CI/operators; it is NOT the app's R2 token.
}

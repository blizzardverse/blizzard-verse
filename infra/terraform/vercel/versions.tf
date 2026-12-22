terraform {
  # 1.11+: write-only arguments (value_wo) + ephemeral variables keep secrets OUT of state/plans.
  required_version = ">= 1.11.0"

  required_providers {
    vercel = {
      source  = "vercel/vercel"
      version = "~> 5.30"
    }
  }

  backend "s3" {}
}

provider "vercel" {
  # VERCEL_API_TOKEN from the environment (team-scoped token, CI/operators only).
  team = var.team_id
}

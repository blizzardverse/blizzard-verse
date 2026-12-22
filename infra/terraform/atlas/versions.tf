terraform {
  # 1.10+: S3 backend native locking (use_lockfile); 1.11+: write-only arguments.
  required_version = ">= 1.10.0"

  required_providers {
    mongodbatlas = {
      source  = "mongodb/mongodbatlas"
      version = "~> 2.0"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # Remote state: encrypted at rest, locked, versioned, access-restricted.
  # State CONTAINS SECRETS (X.509 client certificates when x509_type = "MANAGED"), so:
  #   - S3 bucket: SSE-KMS with a dedicated key, versioning on, public access blocked,
  #     bucket policy limited to the CI role and break-glass admins;
  #   - never use local state for production.
  # Initialise with a backend config file kept out of git:
  #   terraform init -backend-config=backend.hcl
  # backend.hcl:
  #   bucket = "bv-tfstate-prod"   key = "atlas/terraform.tfstate"   region = "ap-south-1"
  #   encrypt = true   kms_key_id = "arn:aws:kms:…"   use_lockfile = true
  backend "s3" {}
}

provider "mongodbatlas" {
  # Credentials from the environment, never from tfvars:
  #   MONGODB_ATLAS_CLIENT_ID / MONGODB_ATLAS_CLIENT_SECRET (service account, preferred) or
  #   MONGODB_ATLAS_PUBLIC_KEY / MONGODB_ATLAS_PRIVATE_KEY (programmatic API key).
}

provider "aws" {
  region = var.aws_region

  # Only used when kms_enabled / private endpoint are on. With both off, these skips let
  # `terraform plan` run without AWS credentials.
  skip_credentials_validation = !local.aws_needed
  skip_requesting_account_id  = !local.aws_needed
  skip_metadata_api_check     = !local.aws_needed
}

terraform {
  # Passwords are only written, never kept in the state. That needs 1.11.
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
  backend "s3" {}
}

locals {
  tags = { Project = "wellness-connect", Environment = var.environment, ManagedBy = "terraform" }
}

provider "aws" {
  region              = "ap-south-1"
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = local.tags
  }
}

# Hyderabad, for copies of the backups. It has to be turned on in the account first.
provider "aws" {
  alias               = "recovery"
  region              = "ap-south-2"
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = local.tags
  }
}

# What an AWS account needs once, before infra/app: places for the images, and the domain.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
  backend "s3" {}
}

variable "account_id" {
  description = "The AWS account. Terraform stops when it is signed in to another one."
  type        = string
}

variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "staging", "production"], var.environment)
    error_message = "Use dev, staging or production."
  }
}

variable "api_domain" {
  description = "The address of the API, for example api.staging.example.in."
  type        = string
}

provider "aws" {
  region              = "ap-south-1"
  allowed_account_ids = [var.account_id]
  default_tags {
    tags = { Project = "wellness-connect", Environment = var.environment, ManagedBy = "terraform" }
  }
}

# `wellness-api` and `wellness-migrate`, see backend/Dockerfile.
resource "aws_ecr_repository" "image" {
  for_each = toset(["api", "migrate"])

  name = "wellness-${each.key}"
  # A version that was tested cannot be replaced by another one with the same name.
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "KMS"
  }
}

resource "aws_ecr_lifecycle_policy" "image" {
  for_each = aws_ecr_repository.image

  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 50 versions"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 50 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_route53_zone" "api" {
  name = var.api_domain
}

output "name_servers" {
  description = "Whoever manages the domain of the hospital adds these as NS records for api_domain."
  value       = aws_route53_zone.api.name_servers
}

output "repositories" {
  value = { for key, repository in aws_ecr_repository.image : key => repository.repository_url }
}

# Files of patients, the archive of the audit log, and the log of the load balancer.

terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.recovery]
    }
  }
}

variable "name" { type = string }
variable "account_id" { type = string }
variable "kms_key_arn" { type = string }
variable "has_copies" { type = bool }
variable "recovery_key_arn" { type = string }
variable "archives_audit_log" { type = bool }
variable "audit_readers" { type = list(string) }

locals {
  # The account ID makes the names unique in the world.
  buckets = merge(
    { files = "${var.name}-files-${var.account_id}" },
    var.archives_audit_log ? { audit = "${var.name}-audit-${var.account_id}" } : {},
  )
  copied = var.has_copies ? local.buckets : {}
}

resource "aws_s3_bucket" "main" {
  for_each = local.buckets
  bucket   = each.value
  # Each file of the archive is locked for 3 years by the backend. Only a new bucket can have this.
  object_lock_enabled = each.key == "audit"
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "main" {
  for_each                = aws_s3_bucket.main
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "main" {
  for_each = aws_s3_bucket.main
  bucket   = each.value.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "main" {
  for_each = aws_s3_bucket.main
  bucket   = each.value.id
  rule {
    bucket_key_enabled = true
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.kms_key_arn
    }
  }
}

resource "aws_s3_bucket_policy" "main" {
  for_each = local.buckets
  bucket   = aws_s3_bucket.main[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "OnlyEncryptedConnections"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = ["arn:aws:s3:::${each.value}", "arn:aws:s3:::${each.value}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.main]
}

resource "aws_s3_bucket_lifecycle_configuration" "files" {
  bucket = aws_s3_bucket.main["files"].id

  rule {
    id     = "uploads-with-malware"
    status = "Enabled"
    filter {
      prefix = "quarantine/"
    }
    expiration {
      days = 30
    }
  }
  # What the backend deletes can be brought back for a week, for example after a mistake.
  rule {
    id     = "deleted-files"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 7
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
  depends_on = [aws_s3_bucket_versioning.main]
}

# --- Copies in Hyderabad ---

resource "aws_s3_bucket" "copy" {
  for_each            = local.copied
  provider            = aws.recovery
  bucket              = "${each.value}-copy"
  object_lock_enabled = each.key == "audit"
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "copy" {
  for_each                = aws_s3_bucket.copy
  provider                = aws.recovery
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "copy" {
  for_each = aws_s3_bucket.copy
  provider = aws.recovery
  bucket   = each.value.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "copy" {
  for_each = aws_s3_bucket.copy
  provider = aws.recovery
  bucket   = each.value.id
  rule {
    bucket_key_enabled = true
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.recovery_key_arn
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "copy" {
  count    = var.has_copies ? 1 : 0
  provider = aws.recovery
  bucket   = aws_s3_bucket.copy["files"].id

  rule {
    id     = "uploads-with-malware"
    status = "Enabled"
    filter {
      prefix = "quarantine/"
    }
    expiration {
      days = 30
    }
  }
  rule {
    id     = "deleted-files"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 7
    }
  }
  depends_on = [aws_s3_bucket_versioning.copy]
}

resource "aws_iam_role" "copy" {
  count = var.has_copies ? 1 : 0
  name  = "${var.name}-file-copies"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "s3.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } }
    }]
  })
}

resource "aws_iam_role_policy" "copy" {
  count = var.has_copies ? 1 : 0
  role  = aws_iam_role.copy[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetReplicationConfiguration", "s3:ListBucket"]
        Resource = [for name in values(local.copied) : "arn:aws:s3:::${name}"]
      },
      {
        Effect = "Allow"
        Action = [
          "s3:GetObjectVersionForReplication", "s3:GetObjectVersionAcl", "s3:GetObjectVersionTagging",
          "s3:GetObjectRetention", "s3:GetObjectLegalHold",
        ]
        Resource = [for name in values(local.copied) : "arn:aws:s3:::${name}/*"]
      },
      {
        Effect   = "Allow"
        Action   = ["s3:ReplicateObject", "s3:ReplicateDelete", "s3:ReplicateTags"]
        Resource = [for name in values(local.copied) : "arn:aws:s3:::${name}-copy/*"]
      },
      {
        Effect   = "Allow"
        Action   = "kms:Decrypt"
        Resource = var.kms_key_arn
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Encrypt", "kms:GenerateDataKey"]
        Resource = var.recovery_key_arn
      },
    ]
  })
}

resource "aws_s3_bucket_replication_configuration" "copy" {
  for_each = local.copied
  bucket   = aws_s3_bucket.main[each.key].id
  role     = aws_iam_role.copy[0].arn

  rule {
    id     = "all"
    status = "Enabled"
    filter {}
    # A file that was erased here is erased there too. Nothing is ever deleted from the archive.
    delete_marker_replication {
      status = each.key == "files" ? "Enabled" : "Disabled"
    }
    source_selection_criteria {
      sse_kms_encrypted_objects {
        status = "Enabled"
      }
    }
    destination {
      bucket        = aws_s3_bucket.copy[each.key].arn
      storage_class = "STANDARD_IA"
      encryption_configuration {
        replica_kms_key_id = var.recovery_key_arn
      }
    }
  }
  depends_on = [aws_s3_bucket_versioning.main, aws_s3_bucket_versioning.copy]
}

# --- Who may read the archive of the audit log ---

resource "aws_iam_role" "audit_reader" {
  count = var.archives_audit_log && length(var.audit_readers) > 0 ? 1 : 0
  name  = "${var.name}-audit-reader"
  # An hour at a time, for named people only.
  max_session_duration = 3600
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { AWS = var.audit_readers }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "audit_reader" {
  count = length(aws_iam_role.audit_reader)
  role  = aws_iam_role.audit_reader[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "s3:ListBucket", Resource = "arn:aws:s3:::${local.buckets.audit}" },
      { Effect = "Allow", Action = "s3:GetObject", Resource = "arn:aws:s3:::${local.buckets.audit}/*" },
      { Effect = "Allow", Action = "kms:Decrypt", Resource = var.kms_key_arn },
    ]
  })
}

# --- The log of the load balancer: addresses and paths with IDs, for 180 days (CERT-In) ---

locals {
  requests_name = "${var.name}-requests-${var.account_id}"
}

resource "aws_s3_bucket" "requests" {
  bucket = local.requests_name
}

resource "aws_s3_bucket_public_access_block" "requests" {
  bucket                  = aws_s3_bucket.requests.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# A load balancer can only write to a bucket that S3 encrypts with its own key.
resource "aws_s3_bucket_server_side_encryption_configuration" "requests" {
  bucket = aws_s3_bucket.requests.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "requests" {
  bucket = aws_s3_bucket.requests.id
  rule {
    id     = "old-logs"
    status = "Enabled"
    filter {}
    expiration {
      days = 180
    }
  }
}

resource "aws_s3_bucket_policy" "requests" {
  bucket = aws_s3_bucket.requests.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "logdelivery.elasticloadbalancing.amazonaws.com" }
        Action    = "s3:PutObject"
        Resource  = "arn:aws:s3:::${local.requests_name}/*"
        Condition = {
          ArnLike = {
            "aws:SourceArn" = "arn:aws:elasticloadbalancing:ap-south-1:${var.account_id}:loadbalancer/*"
          }
        }
      },
      {
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = ["arn:aws:s3:::${local.requests_name}", "arn:aws:s3:::${local.requests_name}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
    ]
  })
  depends_on = [aws_s3_bucket_public_access_block.requests]
}

output "files_bucket" {
  value = aws_s3_bucket.main["files"].bucket
}

output "audit_bucket" {
  value = var.archives_audit_log ? aws_s3_bucket.main["audit"].bucket : null
}

# Only once the load balancer may write to it.
output "requests_bucket" {
  value      = aws_s3_bucket.requests.bucket
  depends_on = [aws_s3_bucket_policy.requests]
}

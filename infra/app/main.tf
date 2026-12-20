locals {
  name = "wellness-${var.environment}"
}

# One key for everything in this environment that holds data.
resource "aws_kms_key" "data" {
  description             = "Data of ${local.name}"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "RightsAreGivenByIam"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${var.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "Logs"
        Effect    = "Allow"
        Principal = { Service = "logs.ap-south-1.amazonaws.com" }
        Action    = ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"]
        Resource  = "*"
        Condition = {
          ArnLike = { "kms:EncryptionContext:aws:logs:arn" = "arn:aws:logs:ap-south-1:${var.account_id}:*" }
        }
      },
      {
        Sid       = "Alarms"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = ["kms:Decrypt", "kms:GenerateDataKey*"]
        Resource  = "*"
        Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } }
      },
    ]
  })
}

resource "aws_kms_alias" "data" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.data.key_id
}

resource "aws_kms_key" "recovery" {
  count    = var.is_protected ? 1 : 0
  provider = aws.recovery

  description             = "Copies of the data of ${local.name}"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}

module "network" {
  source = "./modules/network"

  name         = local.name
  range        = var.network_range
  is_protected = var.is_protected
  kms_key_arn  = aws_kms_key.data.arn
}

module "storage" {
  source = "./modules/storage"
  providers = {
    aws          = aws
    aws.recovery = aws.recovery
  }

  name               = local.name
  account_id         = var.account_id
  kms_key_arn        = aws_kms_key.data.arn
  has_copies         = var.is_protected
  recovery_key_arn   = one(aws_kms_key.recovery[*].arn)
  archives_audit_log = var.archives_audit_log
  audit_readers      = var.audit_readers
}

module "data" {
  source = "./modules/data"
  providers = {
    aws          = aws
    aws.recovery = aws.recovery
  }

  name                       = local.name
  subnet_ids                 = module.network.data_subnet_ids
  database_security_group_id = module.network.security_group_ids.database
  redis_security_group_id    = module.network.security_group_ids.redis
  kms_key_arn                = aws_kms_key.data.arn
  recovery_key_arn           = one(aws_kms_key.recovery[*].arn)
  is_protected               = var.is_protected
  database                   = var.database
  redis_node_type            = var.redis_node_type
  credentials_version        = var.credentials_version
}

module "service" {
  source = "./modules/service"

  name                 = local.name
  is_production        = var.environment == "production"
  is_protected         = var.is_protected
  account_id           = var.account_id
  api_domain           = var.api_domain
  image_tag            = var.image_tag
  settings             = var.settings
  scans_uploads        = var.scans_uploads
  archives_audit_log   = var.archives_audit_log
  runs_jobs_separately = var.runs_jobs_separately
  api_size             = var.api_size
  worker_size          = var.worker_size
  network              = module.network
  storage              = module.storage
  secret_arns          = module.data.secret_arns
  kms_key_arn          = aws_kms_key.data.arn
}

module "monitoring" {
  source = "./modules/monitoring"

  name                = local.name
  emails              = var.alarm_emails
  kms_key_arn         = aws_kms_key.data.arn
  log_group_name      = module.service.log_group_name
  load_balancer       = module.service.load_balancer
  cluster_name        = module.service.cluster_name
  services            = module.service.service_names
  database_id         = module.data.database_id
  database_storage_gb = var.database.storage_gb
  redis_node_ids      = module.data.redis_node_ids
  archives_audit_log  = var.archives_audit_log
}

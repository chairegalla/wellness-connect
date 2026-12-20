# PostgreSQL, Redis, and the secrets of the backend. Passwords and keys are made here and written to
# AWS, but are never in the state of Terraform.

terraform {
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      configuration_aliases = [aws.recovery]
    }
    random = {
      source = "hashicorp/random"
    }
  }
}

variable "name" { type = string }
variable "subnet_ids" { type = list(string) }
variable "database_security_group_id" { type = string }
variable "redis_security_group_id" { type = string }
variable "kms_key_arn" { type = string }
variable "recovery_key_arn" { type = string }
variable "is_protected" { type = bool }
variable "database" {
  type = object({ class = string, storage_gb = number, max_storage_gb = number, backup_days = number })
}
variable "redis_node_type" { type = string }
variable "credentials_version" { type = number }

# New values on every run, but AWS only gets them when the number of the version changes. Letters
# and digits only, because they are part of an address.
ephemeral "random_password" "database" {
  length  = 40
  special = false
}

ephemeral "random_password" "redis" {
  length  = 64
  special = false
}

# --- PostgreSQL ---

resource "aws_db_subnet_group" "main" {
  name       = var.name
  subnet_ids = var.subnet_ids
}

resource "aws_db_parameter_group" "main" {
  name_prefix = "${var.name}-"
  family      = "postgres17"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  # A failed query would be logged with its values, which may be health data.
  parameter {
    name  = "log_min_error_statement"
    value = "panic"
  }
  parameter {
    name  = "log_error_verbosity"
    value = "terse"
  }
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_cloudwatch_log_group" "database" {
  name              = "/aws/rds/instance/${var.name}/postgresql"
  retention_in_days = 180
  kms_key_id        = var.kms_key_arn
}

resource "aws_db_instance" "main" {
  identifier     = var.name
  engine         = "postgres"
  engine_version = "17"
  instance_class = var.database.class

  db_name             = "wellness"
  username            = "wellness"
  password_wo         = ephemeral.random_password.database.result
  password_wo_version = var.credentials_version

  storage_type          = "gp3"
  allocated_storage     = var.database.storage_gb
  max_allocated_storage = var.database.max_storage_gb
  storage_encrypted     = true
  kms_key_id            = var.kms_key_arn

  multi_az               = var.is_protected
  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [var.database_security_group_id]
  publicly_accessible    = false
  parameter_group_name   = aws_db_parameter_group.main.name
  # Its authority is in the image of the backend (backend/Dockerfile).
  ca_cert_identifier = "rds-ca-rsa2048-g1"

  # With the log of changes it can go back to any moment, up to 5 minutes ago. The times are in UTC:
  # backups at 1:00 at night, and changes at 2:30 on Sundays, in India.
  backup_retention_period = var.database.backup_days
  backup_window           = "19:30-20:00"
  maintenance_window      = "sat:21:00-sat:21:30"
  copy_tags_to_snapshot   = true

  deletion_protection       = var.is_protected
  delete_automated_backups  = !var.is_protected
  skip_final_snapshot       = !var.is_protected
  final_snapshot_identifier = var.is_protected ? "${var.name}-final" : null

  enabled_cloudwatch_logs_exports = ["postgresql"]
  depends_on                      = [aws_cloudwatch_log_group.database]
}

# The same backups in Hyderabad, also up to some minutes ago.
resource "aws_db_instance_automated_backups_replication" "recovery" {
  count                  = var.is_protected ? 1 : 0
  provider               = aws.recovery
  source_db_instance_arn = aws_db_instance.main.arn
  kms_key_id             = var.recovery_key_arn
  retention_period       = var.database.backup_days
}

# --- Redis: sign-in codes, limits and the job queues ---

resource "aws_elasticache_subnet_group" "main" {
  name       = var.name
  subnet_ids = var.subnet_ids
}

resource "aws_elasticache_parameter_group" "main" {
  name   = var.name
  family = "redis7"
  # When it is full, it must refuse new jobs rather than forget old ones.
  parameter {
    name  = "maxmemory-policy"
    value = "noeviction"
  }
}

resource "aws_elasticache_replication_group" "main" {
  replication_group_id = var.name
  description          = "Codes, limits and jobs"
  engine               = "redis"
  engine_version       = "7.1"
  node_type            = var.redis_node_type
  parameter_group_name = aws_elasticache_parameter_group.main.name
  subnet_group_name    = aws_elasticache_subnet_group.main.name
  security_group_ids   = [var.redis_security_group_id]

  num_cache_clusters         = var.is_protected ? 2 : 1
  automatic_failover_enabled = var.is_protected
  multi_az_enabled           = var.is_protected

  at_rest_encryption_enabled = true
  kms_key_id                 = var.kms_key_arn
  transit_encryption_enabled = true
  auth_token_wo              = ephemeral.random_password.redis.result
  auth_token_wo_version      = var.credentials_version
  auth_token_update_strategy = "SET"

  snapshot_retention_limit = var.is_protected ? 7 : 1
  snapshot_window          = "20:00-21:00"
  maintenance_window       = "sat:21:30-sat:22:30"
}

# --- Secrets ---

resource "aws_secretsmanager_secret" "connections" {
  name        = "${var.name}/connections"
  description = "Addresses of PostgreSQL and Redis with their passwords"
  kms_key_id  = var.kms_key_arn
}

locals {
  database_host = "${aws_db_instance.main.address}:5432/wellness"
  redis_host    = "${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
}

resource "aws_secretsmanager_secret_version" "connections" {
  secret_id = aws_secretsmanager_secret.connections.id
  secret_string_wo = jsonencode({
    DATABASE_URL = "postgresql://wellness:${ephemeral.random_password.database.result}@${local.database_host}?sslmode=verify-full"
    # `prisma migrate` has names of its own for the same thing.
    MIGRATE_DATABASE_URL = "postgresql://wellness:${ephemeral.random_password.database.result}@${local.database_host}?sslmode=require&sslaccept=strict&sslcert=/app/rds-ca.pem"
    REDIS_URL            = "rediss://:${ephemeral.random_password.redis.result}@${local.redis_host}"
  })
  secret_string_wo_version = var.credentials_version
}

ephemeral "random_password" "otp" {
  length  = 64
  special = false
}

ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}

ephemeral "random_bytes" "policy_numbers" {
  length = 32
}

# Made once. After that people change them (docs/security.md), and Terraform leaves them alone.
# Without POLICY_NUMBER_KEY the policy numbers of the patients can never be read again.
resource "aws_secretsmanager_secret" "app" {
  name                    = "${var.name}/app"
  description             = "Keys of the backend"
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = 30
  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id
  secret_string_wo = jsonencode({
    OTP_SECRET        = ephemeral.random_password.otp.result
    JWT_SECRET        = ephemeral.random_password.jwt.result
    JWT_OTHER_SECRETS = ""
    POLICY_NUMBER_KEY = ephemeral.random_bytes.policy_numbers.base64
  })
  # Never raise it: that would replace all the keys.
  secret_string_wo_version = 1
  lifecycle {
    prevent_destroy = true
  }
}

output "database_id" {
  value = aws_db_instance.main.identifier
}

output "redis_node_ids" {
  value = [for number in range(var.is_protected ? 2 : 1) : format("%s-%03d", var.name, number + 1)]
}

output "app_secret_name" {
  value = aws_secretsmanager_secret.app.name
}

# Only once there is something in them.
output "secret_arns" {
  value = {
    connections = aws_secretsmanager_secret.connections.arn
    app         = aws_secretsmanager_secret.app.arn
  }
  depends_on = [
    aws_secretsmanager_secret_version.connections,
    aws_secretsmanager_secret_version.app,
  ]
}

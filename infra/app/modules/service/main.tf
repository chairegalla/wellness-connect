# The backend on Fargate: the API, the jobs, and a task that updates the database.

variable "name" { type = string }
variable "is_production" { type = bool }
variable "is_protected" { type = bool }
variable "account_id" { type = string }
variable "api_domain" { type = string }
variable "image_tag" { type = string }
variable "settings" { type = map(string) }
variable "scans_uploads" { type = bool }
variable "runs_jobs_separately" { type = bool }
variable "api_size" {
  type = object({ cpu = number, memory = number, min = number, max = number })
}
variable "worker_size" {
  type = object({ cpu = number, memory = number, count = number })
}
variable "network" {
  type = object({
    vpc_id             = string
    public_subnet_ids  = list(string)
    app_subnet_ids     = list(string)
    security_group_ids = map(string)
  })
}
variable "storage" {
  type = object({ files_bucket = string, audit_bucket = string, requests_bucket = string })
}
variable "secret_arns" {
  type = object({ connections = string, app = string })
}
variable "kms_key_arn" { type = string }
variable "archives_audit_log" { type = bool }

locals {
  registry = "${var.account_id}.dkr.ecr.ap-south-1.amazonaws.com"
  settings = merge(
    {
      APP_ENV              = var.is_production ? "production" : ""
      AWS_REGION           = "ap-south-1"
      PORT                 = "3000"
      LOG_LEVEL            = "info"
      NODE_EXTRA_CA_CERTS  = "/app/rds-ca.pem"
      DOCTOR_VISIT_URL     = "https://${var.api_domain}/doctor-visit"
      TRUSTED_PROXIES      = "1"
      FILE_STORAGE_ADAPTER = "s3"
      FILE_STORAGE_BUCKET  = var.storage.files_bucket
    },
    var.archives_audit_log ? {
      AUDIT_ARCHIVE_ADAPTER = "s3"
      AUDIT_ARCHIVE_BUCKET  = var.storage.audit_bucket
    } : {},
    var.scans_uploads ? {
      MALWARE_SCANNER_ADAPTER = "clamav"
      CLAMAV_HOST             = "127.0.0.1"
      CLAMAV_PORT             = "3310"
    } : {},
    var.settings,
  )
  secrets = {
    DATABASE_URL      = "${var.secret_arns.connections}:DATABASE_URL::"
    REDIS_URL         = "${var.secret_arns.connections}:REDIS_URL::"
    OTP_SECRET        = "${var.secret_arns.app}:OTP_SECRET::"
    JWT_SECRET        = "${var.secret_arns.app}:JWT_SECRET::"
    JWT_OTHER_SECRETS = "${var.secret_arns.app}:JWT_OTHER_SECRETS::"
    POLICY_NUMBER_KEY = "${var.secret_arns.app}:POLICY_NUMBER_KEY::"
  }
  # Whether each of them runs the jobs. Without a worker, the API does.
  runs_jobs = merge(
    { api = var.runs_jobs_separately ? "false" : "true" },
    var.runs_jobs_separately ? { worker = "true" } : {},
  )
  size = {
    api    = { cpu = var.api_size.cpu, memory = var.api_size.memory }
    worker = { cpu = var.worker_size.cpu, memory = var.worker_size.memory }
  }
  log_to = {
    for name in ["api", "worker", "migrate", "clamav"] : name => {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.backend.name
        "awslogs-region"        = "ap-south-1"
        "awslogs-stream-prefix" = name
      }
    }
  }
  # Uploads arrive at the API only. ClamAV gets new lists of malware by itself.
  scanner = {
    name      = "clamav"
    image     = "clamav/clamav:1.4"
    essential = true
    healthCheck = {
      command     = ["CMD-SHELL", "clamdcheck.sh"]
      interval    = 30
      timeout     = 10
      retries     = 10
      startPeriod = 300
    }
    logConfiguration = local.log_to.clamav
  }
}

# The backend takes personal and health data out of each line. 180 days, as CERT-In asks.
resource "aws_cloudwatch_log_group" "backend" {
  name              = "/${var.name}/backend"
  retention_in_days = 180
  kms_key_id        = var.kms_key_arn
}

# --- Rights ---

locals {
  for_tasks = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
      Action    = "sts:AssumeRole"
      Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } }
    }]
  })
}

# For AWS, to start the containers.
resource "aws_iam_role" "start" {
  name               = "${var.name}-start"
  assume_role_policy = local.for_tasks
}

resource "aws_iam_role_policy_attachment" "start" {
  role       = aws_iam_role.start.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "start" {
  role = aws_iam_role.start.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "secretsmanager:GetSecretValue"
        Resource = [var.secret_arns.connections, var.secret_arns.app]
      },
      {
        Effect   = "Allow"
        Action   = "kms:Decrypt"
        Resource = var.kms_key_arn
      },
    ]
  })
}

# For the backend itself. The archive of the audit log can only be added to.
resource "aws_iam_role" "backend" {
  name               = "${var.name}-backend"
  assume_role_policy = local.for_tasks
}

locals {
  file_rights = [
    {
      Effect = "Allow"
      # Without it, S3 says "not allowed" about a file that is not there.
      Action   = ["s3:ListBucket"]
      Resource = "arn:aws:s3:::${var.storage.files_bucket}"
    },
    {
      Effect   = "Allow"
      Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
      Resource = "arn:aws:s3:::${var.storage.files_bucket}/*"
    },
    {
      Effect   = "Allow"
      Action   = ["kms:Decrypt", "kms:GenerateDataKey"]
      Resource = var.kms_key_arn
    },
  ]
  archive_rights = [
    for bucket in var.archives_audit_log ? [var.storage.audit_bucket] : [] : {
      Effect   = "Allow"
      Action   = ["s3:PutObject", "s3:PutObjectRetention"]
      Resource = "arn:aws:s3:::${bucket}/*"
    }
  ]
}

resource "aws_iam_role_policy" "backend" {
  role = aws_iam_role.backend.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = concat(local.file_rights, local.archive_rights)
  })
}

# --- Containers ---

resource "aws_ecs_cluster" "main" {
  name = var.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_ecs_task_definition" "backend" {
  for_each = local.runs_jobs

  family                   = "${var.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = local.size[each.key].cpu
  memory                   = local.size[each.key].memory
  execution_role_arn       = aws_iam_role.start.arn
  task_role_arn            = aws_iam_role.backend.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode(concat(
    [merge(
      {
        name                   = each.key
        image                  = "${local.registry}/wellness-api:${var.image_tag}"
        essential              = true
        readonlyRootFilesystem = true
        stopTimeout            = 30
        linuxParameters        = { initProcessEnabled = true }
        portMappings           = [{ containerPort = 3000, protocol = "tcp" }]
        environment = [
          for name, value in merge(local.settings, { RUN_JOBS = each.value }) :
          { name = name, value = value }
        ]
        secrets = [for name, from in local.secrets : { name = name, valueFrom = from }]
        healthCheck = {
          command     = ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/health || exit 1"]
          interval    = 30
          timeout     = 5
          retries     = 3
          startPeriod = 60
        }
        logConfiguration = local.log_to[each.key]
      },
      # Until ClamAV has read its list of malware, no upload could be accepted.
      { for name in var.scans_uploads && each.key == "api" ? ["dependsOn"] : [] :
      name => [{ containerName = "clamav", condition = "HEALTHY" }] },
    )],
    [for scanner in [local.scanner] : scanner if var.scans_uploads && each.key == "api"],
  ))
}

# Started by the deployment before a new version, and stops when it is done.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${var.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.start.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  container_definitions = jsonencode([{
    name      = "migrate"
    image     = "${local.registry}/wellness-migrate:${var.image_tag}"
    essential = true
    secrets = [
      { name = "DATABASE_URL", valueFrom = "${var.secret_arns.connections}:MIGRATE_DATABASE_URL::" },
    ]
    logConfiguration = local.log_to.migrate
  }])
}

resource "aws_ecs_service" "backend" {
  for_each = local.runs_jobs

  name            = each.key
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.backend[each.key].arn
  desired_count   = each.key == "api" ? var.api_size.min : var.worker_size.count
  launch_type     = "FARGATE"
  propagate_tags  = "SERVICE"
  # ClamAV needs some minutes before the first answer.
  health_check_grace_period_seconds = each.key == "api" ? 420 : null

  # A version that does not start is taken back.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets         = var.network.app_subnet_ids
    security_groups = [var.network.security_group_ids.app]
  }
  dynamic "load_balancer" {
    for_each = each.key == "api" ? [1] : []
    content {
      target_group_arn = aws_lb_target_group.api.arn
      container_name   = "api"
      container_port   = 3000
    }
  }
  depends_on = [aws_lb_listener.https, aws_iam_role_policy.start, aws_iam_role_policy.backend]
  lifecycle {
    # The rules below change it.
    ignore_changes = [desired_count]
  }
}

resource "aws_appautoscaling_target" "api" {
  count              = var.api_size.max > var.api_size.min ? 1 : 0
  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.backend["api"].name}"
  min_capacity       = var.api_size.min
  max_capacity       = var.api_size.max
}

resource "aws_appautoscaling_policy" "api" {
  count              = length(aws_appautoscaling_target.api)
  name               = "${var.name}-api-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = aws_appautoscaling_target.api[0].resource_id
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

output "cluster_name" {
  value = aws_ecs_cluster.main.name
}

output "service_names" {
  value = keys(local.runs_jobs)
}

output "log_group_name" {
  value = aws_cloudwatch_log_group.backend.name
}

output "migration_task_arn" {
  value = aws_ecs_task_definition.migrate.arn
}

output "load_balancer" {
  value = {
    name         = aws_lb.main.arn_suffix
    target_group = aws_lb_target_group.api.arn_suffix
  }
}

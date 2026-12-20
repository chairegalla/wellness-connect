# Who is told when something is wrong. What to do then is in docs/incident-response.md.

variable "name" { type = string }
variable "emails" { type = list(string) }
variable "kms_key_arn" { type = string }
variable "log_group_name" { type = string }
variable "load_balancer" {
  type = object({ name = string, target_group = string })
}
variable "cluster_name" { type = string }
variable "services" { type = list(string) }
variable "database_id" { type = string }
variable "database_storage_gb" { type = number }
variable "redis_node_ids" { type = list(string) }
variable "archives_audit_log" { type = bool }

resource "aws_sns_topic" "alarms" {
  name              = "${var.name}-alarms"
  kms_master_key_id = var.kms_key_arn
}

resource "aws_sns_topic_subscription" "email" {
  for_each  = toset(var.emails)
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = each.value
}

locals {
  log_space = "${var.name}/backend"

  # Lines in the log of the backend. `most` of them within `minutes` are fine. The texts have to be
  # those in the code: a test of the backend compares them.
  lines = merge(
    {
      bulk-access       = { text = "Security: one account opened very many records", most = 0, minutes = 5 }
      token-reused      = { text = "Security: used refresh token presented again", most = 0, minutes = 5 }
      malware           = { text = "Security: malware was found in an upload", most = 0, minutes = 5 }
      many-numbers      = { text = "Security: codes were requested for many numbers", most = 0, minutes = 5 }
      record-denied     = { text = "Security: access to a record was denied", most = 20, minutes = 60 }
      profile-denied    = { text = "Security: access to a profile was denied", most = 20, minutes = 60 }
      wrong-pins        = { text = "Security: a session ended after too many wrong PINs", most = 20, minutes = 60 }
      doctor-link       = { text = "Security: the link of a doctor to a video visit was refused", most = 20, minutes = 60 }
      webhook-signature = { text = "Security: a payment webhook with a wrong signature was refused", most = 5, minutes = 60 }
      jobs-failed       = { text = "Job failed", most = 50, minutes = 60 }
    },
    var.archives_audit_log ? {
      # It runs every minute, so this means for about an hour.
      audit-archive = { text = "Job failed", queue = "audit-archive", most = 40, minutes = 60 }
    } : {},
  )
}

resource "aws_cloudwatch_log_metric_filter" "line" {
  for_each       = local.lines
  name           = "${var.name}-${each.key}"
  log_group_name = var.log_group_name
  pattern = join("", [
    "{ $.msg = \"${each.value.text}\"",
    lookup(each.value, "queue", null) == null ? "" : " && $.queue = \"${lookup(each.value, "queue", "")}\"",
    " }",
  ])
  metric_transformation {
    namespace     = local.log_space
    name          = each.key
    value         = "1"
    default_value = "0"
  }
}

# Errors of every kind: level 50 and above.
resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "${var.name}-errors"
  log_group_name = var.log_group_name
  pattern        = "{ $.level >= 50 }"
  metric_transformation {
    namespace     = local.log_space
    name          = "errors"
    value         = "1"
    default_value = "0"
  }
}

locals {
  from_lines = {
    for key, line in local.lines : key => {
      about     = "More than ${line.most} in ${line.minutes} minutes: ${line.text}"
      space     = local.log_space, metric = key, of = {}
      statistic = "Sum", more_than = line.most, minutes = line.minutes, times = 1
    }
  }

  balancer = { LoadBalancer = var.load_balancer.name }
  targets  = { LoadBalancer = var.load_balancer.name, TargetGroup = var.load_balancer.target_group }
  database = { DBInstanceIdentifier = var.database_id }

  from_aws = {
    errors = {
      about     = "The backend logs many errors"
      space     = local.log_space, metric = "errors", of = {}
      statistic = "Sum", more_than = 50, minutes = 5, times = 2
    }
    failed-requests = {
      about     = "Requests of the app fail (5xx)"
      space     = "AWS/ApplicationELB", metric = "HTTPCode_Target_5XX_Count", of = local.targets
      statistic = "Sum", more_than = 20, minutes = 5, times = 1
    }
    no-answer = {
      about     = "The load balancer gets no answer from the backend"
      space     = "AWS/ApplicationELB", metric = "HTTPCode_ELB_5XX_Count", of = local.balancer
      statistic = "Sum", more_than = 10, minutes = 5, times = 1
    }
    slow = {
      about     = "One request in 20 takes over 3 seconds"
      space     = "AWS/ApplicationELB", metric = "TargetResponseTime", of = local.targets
      statistic = "p95", more_than = 3, minutes = 5, times = 3
    }
    database-busy = {
      about     = "The processor of the database is busy"
      space     = "AWS/RDS", metric = "CPUUtilization", of = local.database
      statistic = "Average", more_than = 80, minutes = 5, times = 3
    }
    database-connections = {
      about     = "Many connections to the database"
      space     = "AWS/RDS", metric = "DatabaseConnections", of = local.database
      statistic = "Maximum", more_than = 80, minutes = 5, times = 2
    }
  }

  from_redis = merge([
    for id in var.redis_node_ids : {
      "${id}-memory" = {
        about     = "Redis is nearly full. Then it refuses new jobs and sign-in codes"
        space     = "AWS/ElastiCache", metric = "DatabaseMemoryUsagePercentage", of = { CacheClusterId = id }
        statistic = "Maximum", more_than = 75, minutes = 5, times = 2
      }
      "${id}-busy" = {
        about     = "Redis is busy"
        space     = "AWS/ElastiCache", metric = "EngineCPUUtilization", of = { CacheClusterId = id }
        statistic = "Average", more_than = 80, minutes = 5, times = 3
      }
    }
  ]...)
}

resource "aws_cloudwatch_metric_alarm" "above" {
  for_each = merge(local.from_lines, local.from_aws, local.from_redis)

  alarm_name          = "${var.name}-${each.key}"
  alarm_description   = each.value.about
  namespace           = each.value.space
  metric_name         = each.value.metric
  dimensions          = each.value.of
  statistic           = startswith(each.value.statistic, "p") ? null : each.value.statistic
  extended_statistic  = startswith(each.value.statistic, "p") ? each.value.statistic : null
  comparison_operator = "GreaterThanThreshold"
  threshold           = each.value.more_than
  period              = each.value.minutes * 60
  evaluation_periods  = each.value.times
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

locals {
  # Here no data is as bad as a low number.
  below = merge(
    {
      api-down = {
        about = "No copy of the API answers"
        space = "AWS/ApplicationELB", metric = "HealthyHostCount", of = local.targets, less_than = 1
      }
      database-storage = {
        about     = "The disk of the database is nearly full"
        space     = "AWS/RDS", metric = "FreeStorageSpace", of = local.database
        less_than = var.database_storage_gb * 0.1 * 1024 * 1024 * 1024
      }
    },
    {
      for service in var.services : "${service}-not-running" => {
        about     = "No copy of the service \"${service}\" runs"
        space     = "ECS/ContainerInsights", metric = "RunningTaskCount"
        of        = { ClusterName = var.cluster_name, ServiceName = service }
        less_than = 1
      }
    },
  )
}

resource "aws_cloudwatch_metric_alarm" "below" {
  for_each = local.below

  alarm_name          = "${var.name}-${each.key}"
  alarm_description   = each.value.about
  namespace           = each.value.space
  metric_name         = each.value.metric
  dimensions          = each.value.of
  statistic           = "Minimum"
  comparison_operator = "LessThanThreshold"
  threshold           = each.value.less_than
  period              = 60
  evaluation_periods  = 5
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

output "alarm_names" {
  value = concat(keys(aws_cloudwatch_metric_alarm.above), keys(aws_cloudwatch_metric_alarm.below))
}

# Plans the production environment against a pretended AWS, so no account is needed:
#   terraform init -backend=false
#   terraform test -test-directory=tests/production -var-file=envs/production.tfvars
# It finds mistakes in the code, but not what only AWS itself would refuse.

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["ap-south-1a", "ap-south-1b", "ap-south-1c"] }
  }
}

mock_provider "aws" {
  alias = "recovery"
}

variables {
  account_id    = "111111111111"
  api_domain    = "api.example.in"
  image_tag     = "test"
  alarm_emails  = ["alarms@example.in"]
  audit_readers = ["arn:aws:iam::111111111111:role/security"]
}

run "production" {
  command = plan

  assert {
    condition     = module.data.redis_node_ids == ["wellness-production-001", "wellness-production-002"]
    error_message = "Redis needs a spare part."
  }
  assert {
    condition     = length(module.service.service_names) == 2
    error_message = "The jobs need a service of their own."
  }
  assert {
    condition     = length(aws_kms_key.recovery) == 1
    error_message = "Copies of the backups need a key in Hyderabad."
  }
  assert {
    condition     = module.storage.audit_bucket == "wellness-production-audit-111111111111"
    error_message = "The audit log has to be archived."
  }
  assert {
    condition     = contains(module.monitoring.alarm_names, "audit-archive") && contains(module.monitoring.alarm_names, "worker-not-running")
    error_message = "Somebody has to be told when the archive or the jobs stop."
  }
}

run "wrong_environment" {
  command = plan
  variables {
    environment = "prod"
  }
  expect_failures = [var.environment]
}

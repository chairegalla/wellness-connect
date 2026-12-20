# Dev and staging, like tests/production:
#   terraform test -test-directory=tests/small -var-file=envs/dev.tfvars

mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["ap-south-1a", "ap-south-1b", "ap-south-1c"] }
  }
}

mock_provider "aws" {
  alias = "recovery"
}

variables {
  account_id   = "222222222222"
  api_domain   = "api.dev.example.in"
  image_tag    = "test"
  alarm_emails = []
}

run "small" {
  command = plan

  # The mock hospital is in the memory of one copy.
  assert {
    condition     = module.service.service_names == ["api"] && var.api_size.max == 1
    error_message = "With mock adapters there may be only one copy of the backend."
  }
  # Its files are locked for 3 years, so it would be in the way of deleting the environment.
  assert {
    condition     = module.storage.audit_bucket == null
    error_message = "Made-up data needs no archive that nobody can delete."
  }
  assert {
    condition     = length(aws_kms_key.recovery) == 0
    error_message = "Made-up data needs no copies in Hyderabad."
  }
}

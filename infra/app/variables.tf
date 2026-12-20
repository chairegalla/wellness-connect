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
  description = "The address of the API, as given to infra/account."
  type        = string
}

variable "image_tag" {
  description = "The version of the backend to run. Both images need it in ECR."
  type        = string
}

variable "alarm_emails" {
  description = "Who is told about alarms. Each address gets a message from AWS and has to confirm."
  type        = list(string)
}

variable "settings" {
  description = "Settings of the backend that are no secrets, see backend/.env.example."
  type        = map(string)
}

variable "network_range" {
  description = "Addresses of the private network (/16). It may not overlap with the network of the hospital, or the VPN will not work."
  type        = string
}

variable "is_protected" {
  description = "For real patients: spare parts in two data centres, copies in Hyderabad, and no deletion by accident."
  type        = bool
}

variable "scans_uploads" {
  description = "Runs ClamAV next to the API. Without it the mock finds only the standard test file."
  type        = bool
}

variable "archives_audit_log" {
  description = "Copies the audit log to storage that nobody can delete for 3 years, not even AWS."
  type        = bool
}

variable "runs_jobs_separately" {
  description = "One service for the app and one for the jobs. Not with mock adapters: they keep their data in memory, so both would have a hospital of their own."
  type        = bool
}

variable "audit_readers" {
  description = "ARNs of the IAM roles of the named people who may read the archive of the audit log."
  type        = list(string)
  default     = []
}

variable "api_size" {
  description = "Of one copy of the API with ClamAV: CPU (1024 is one processor), memory in MB, and how many copies."
  type        = object({ cpu = number, memory = number, min = number, max = number })
}

variable "worker_size" {
  type    = object({ cpu = number, memory = number, count = number })
  default = { cpu = 512, memory = 1024, count = 1 }
}

variable "database" {
  type = object({ class = string, storage_gb = number, max_storage_gb = number, backup_days = number })
}

variable "redis_node_type" {
  type = string
}

variable "credentials_version" {
  description = "Raise it by one for new passwords of the database and Redis. Then start the services again."
  type        = number
  default     = 1
}

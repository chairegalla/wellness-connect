output "api_url" {
  value = "https://${var.api_domain}"
}

output "cluster" {
  value = module.service.cluster_name
}

output "services" {
  value = module.service.service_names
}

output "migration" {
  description = "For `aws ecs run-task`, which updates the database before a new version starts."
  value = {
    task_definition = module.service.migration_task_arn
    subnets         = module.network.app_subnet_ids
    security_groups = [module.network.security_group_ids.app]
  }
}

output "app_secret" {
  description = "Holds the keys that docs/security.md says how to change."
  value       = module.data.app_secret_name
}

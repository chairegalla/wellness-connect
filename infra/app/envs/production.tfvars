# Real patients. The backend refuses to start here while any adapter is still a mock: add the names
# of the real ones to `settings` (backend/.env.example).
environment          = "production"
network_range        = "10.62.0.0/16"
is_protected         = true
scans_uploads        = true
archives_audit_log   = true
runs_jobs_separately = true
api_size             = { cpu = 1024, memory = 4096, min = 2, max = 6 }
worker_size          = { cpu = 512, memory = 1024, count = 2 }
database             = { class = "db.m7g.large", storage_gb = 100, max_storage_gb = 500, backup_days = 35 }
redis_node_type      = "cache.m7g.large"
settings = {
  MAIN_BRANCH_ID  = "BR-AMP"
  EMERGENCY_PHONE = "+919559551955"
}

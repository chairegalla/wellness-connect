# Made-up data only. Everything outside is a mock.
environment          = "dev"
network_range        = "10.60.0.0/16"
is_protected         = false
scans_uploads        = false
archives_audit_log   = false
runs_jobs_separately = false
# One copy: the mock hospital is in its memory.
api_size        = { cpu = 512, memory = 1024, min = 1, max = 1 }
database        = { class = "db.t4g.micro", storage_gb = 20, max_storage_gb = 50, backup_days = 7 }
redis_node_type = "cache.t4g.micro"
settings = {
  MAIN_BRANCH_ID  = "BR-AMP"
  EMERGENCY_PHONE = "+919559551955"
  OTP_MOCK_PRINT  = "true"
}

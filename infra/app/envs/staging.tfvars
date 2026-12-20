# Like production, but smaller, and never with real patients.
environment        = "staging"
network_range      = "10.61.0.0/16"
is_protected       = false
scans_uploads      = true
archives_audit_log = false
# Turn this on, and have 2 copies, once staging uses the test system of the hospital. Until then the
# mock hospital is in the memory of one copy.
runs_jobs_separately = false
api_size             = { cpu = 1024, memory = 4096, min = 1, max = 1 }
database             = { class = "db.t4g.small", storage_gb = 20, max_storage_gb = 100, backup_days = 7 }
redis_node_type      = "cache.t4g.small"
settings = {
  MAIN_BRANCH_ID  = "BR-AMP"
  EMERGENCY_PHONE = "+919559551955"
  OTP_MOCK_PRINT  = "true"
}

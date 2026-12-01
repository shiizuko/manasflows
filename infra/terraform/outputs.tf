output "panel_url" {
  description = "Open this. Also the authorised JavaScript origin of the Google OAuth client."
  value       = "${local.api_base}/"
}
output "slack_events_url" { value = "${local.api_base}/slack/events" }
output "concierge_events_url" { value = "${local.api_base}/concierge/events" }
output "fix_result_url" { value = "${local.api_base}/fix/result" }
output "knowledge_bucket" { value = local.bucket }
output "knowledge_sync_role_arn" { value = aws_iam_role.knowledge_sync.arn }
output "fix_instance_id" { value = local.use_vm ? aws_instance.fix[0].id : null }

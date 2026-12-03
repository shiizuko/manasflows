variable "region" {
  type    = string
  default = "us-east-1"
}

variable "name" {
  description = "Prefix of every resource."
  type        = string
  default     = "manasflows"
}

# ---- Sign-in ----
variable "google_client_id" {
  description = "OAuth client ID (type Web) from Google Cloud. The panel signs people in with it. Not a secret."
  type        = string
}

variable "allowed_domain" {
  description = "Google Workspace domain whose accounts may use the panel."
  type        = string
  default     = "kipon.io"
}

# ---- Models ----
variable "model_provider" {
  description = "anthropic: Claude API, signed in by workload identity federation. bedrock: Bedrock inference profiles (then use us.anthropic.* model IDs)."
  type        = string
  default     = "anthropic"
  validation {
    condition     = contains(["anthropic", "bedrock"], var.model_provider)
    error_message = "model_provider must be anthropic or bedrock."
  }
}

variable "model_fast" {
  type    = string
  default = "claude-haiku-5-5"
}

variable "model_mid" {
  type    = string
  default = "claude-sonnet-5-5"
}

variable "model_strong" {
  type    = string
  default = "claude-opus-5-5"
}

# Workload identity federation: which Anthropic rule, organization, service account and workspace
# the triage function's AWS role signs in to. Identifiers, not secrets.
variable "anthropic_federation_rule_id" {
  type    = string
  default = "fdrl_01NiYnWZYqJesVVia4JTG3cA"
}

variable "anthropic_organization_id" {
  type    = string
  default = "23c4ab21-f530-4d45-b032-5fe10c32c090"
}

variable "anthropic_service_account_id" {
  type    = string
  default = "svac_01CW6WvgcyXW33ssVFYNi4Qj"
}

variable "anthropic_workspace_id" {
  type    = string
  default = "wrkspc_01J8LsPejp4Q8HCKmnETeHRT"
}

variable "fix_model" {
  description = "Model the fix agent runs on."
  type        = string
  default     = "us.anthropic.claude-sonnet-5-5"
}

# ---- Product repository ----
variable "product_repo" {
  description = "owner/name of the repository the agent reads and fixes (exact casing)."
  type        = string
  default     = "Kipon-Co/Unique"
}

variable "create_github_oidc_provider" {
  description = "An account can hold only one GitHub OIDC provider. Set to false if it already exists."
  type        = bool
  default     = true
}

# ---- Fix agent ----
variable "fix_enabled" {
  description = "Whether a clear defect is sent to the fix agent. Off: everything goes to a person."
  type        = bool
  default     = false
}

variable "fix_runner" {
  description = "vm: on-demand EC2 instance, no GitHub Actions minutes. actions: workflow in the product repository."
  type        = string
  default     = "vm"
  validation {
    condition     = contains(["vm", "actions"], var.fix_runner)
    error_message = "fix_runner must be vm or actions."
  }
}

variable "fix_instance_type" {
  type    = string
  default = "t4g.large"
}

# ---- Optional integrations ----
variable "concierge_reply_url" {
  description = "Webhook of the product API that receives internal notes for support conversations."
  type        = string
  default     = ""
}

variable "posthog_host" {
  type    = string
  default = ""
}

variable "posthog_project_id" {
  type    = string
  default = ""
}

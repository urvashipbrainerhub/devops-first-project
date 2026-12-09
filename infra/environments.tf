# The two GitHub environments used by .github/workflows/deploy.yml, with their rules.
# Secrets (RENDER_DEPLOY_HOOK_URL) are NOT managed here: their values would end up
# in the Terraform state file. They stay set by hand in GitHub.

# ----- staging: deploys automatically, only from main -----
resource "github_repository_environment" "staging" {
  repository          = var.repository
  environment         = "staging"
  can_admins_bypass   = false
  prevent_self_review = false

  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true # = "Selected branches and tags" in the GitHub page
  }
}

resource "github_repository_environment_deployment_policy" "staging_main" {
  repository     = var.repository
  environment    = github_repository_environment.staging.environment
  branch_pattern = "main"
}

# ----- production: needs an approval, admins can't skip it, only from main -----
resource "github_repository_environment" "production" {
  repository          = var.repository
  environment         = "production"
  can_admins_bypass   = false
  prevent_self_review = false

  reviewers {
    users = [var.production_reviewer_id]
  }

  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true
  }
}

resource "github_repository_environment_deployment_policy" "production_main" {
  repository     = var.repository
  environment    = github_repository_environment.production.environment
  branch_pattern = "main"
}

# ----- RENDER_APP_URL variable in each environment -----
resource "github_actions_environment_variable" "app_url" {
  for_each = var.app_urls # one per key: staging, production

  repository    = var.repository
  environment   = each.key
  variable_name = "RENDER_APP_URL"
  value         = each.value

  depends_on = [github_repository_environment.staging, github_repository_environment.production]
}

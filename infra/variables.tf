# Inputs. The values are in terraform.tfvars; nothing here is secret.

variable "github_owner" {
  description = "GitHub account that owns the repository"
  type        = string
}

variable "repository" {
  description = "Repository name (without the owner)"
  type        = string
}

variable "production_reviewer_id" {
  description = "Numeric GitHub user id who must approve production deploys (gh api users/<name> --jq .id)"
  type        = number
}

variable "app_urls" {
  description = "Public URL of each Render service, used by the deploy job to check /version"
  type        = map(string)

  validation {
    condition     = alltrue([for url in values(var.app_urls) : can(regex("^https://[a-z0-9.-]+$", url))])
    error_message = "Each URL must be https://host with no path, space or newline."
  }
}

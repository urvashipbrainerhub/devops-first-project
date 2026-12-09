# Which Terraform and which providers (plug-ins) this folder needs.
terraform {
  required_version = ">= 1.9"

  required_providers {
    github = {
      source  = "integrations/github"
      version = "~> 6.6" # any 6.x from 6.6 on; the exact one is pinned in .terraform.lock.hcl
    }
  }
}

# The GitHub provider talks to the GitHub API as you.
# The token is read from the GITHUB_TOKEN environment variable: it is never written in a file.
provider "github" {
  owner = var.github_owner
}

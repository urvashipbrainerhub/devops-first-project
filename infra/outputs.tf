# Printed after apply, and with "terraform output".
output "environments" {
  description = "Environments managed here and the URL each deploy checks"
  value = {
    for name, url in var.app_urls : name => {
      url              = url
      needs_approval   = name == "production"
      allowed_branches = ["main"]
    }
  }
}

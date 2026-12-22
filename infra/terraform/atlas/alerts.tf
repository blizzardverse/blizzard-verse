# Atlas alert configurations. Atlas has NO native "failed logins" metric: failed
# authentications are captured by database auditing (auditing.tf filter: atype=authenticate)
# and, at the application layer, by stream B's detection rules (auth.login.failed bursts).
# What Atlas can alert on natively is below: connection spikes, collection-scan storms
# (often a symptom of injection/enumeration), and project security events.

locals {
  # Project events that indicate access-control changes. Names follow the Atlas alert
  # event-type list; `terraform apply` fails loudly (nothing is silently ignored) if Atlas
  # renames one, in which case adjust it here.
  security_events = {
    joined_project    = "JOINED_GROUP"
    removed_project   = "REMOVED_FROM_GROUP"
    user_roles_change = "USER_ROLES_CHANGED_AUDIT"
  }
}

resource "mongodbatlas_alert_configuration" "connections" {
  project_id = mongodbatlas_project.this.id
  event_type = "OUTSIDE_METRIC_THRESHOLD"
  enabled    = true

  metric_threshold_config {
    metric_name = "CONNECTIONS_PERCENT"
    operator    = "GREATER_THAN"
    threshold   = var.connection_alert_threshold_percent
    units       = "RAW"
    mode        = "AVERAGE"
  }

  notification {
    type_name     = "GROUP"
    roles         = ["GROUP_OWNER"]
    interval_min  = 15
    delay_min     = 0
    email_enabled = true
    sms_enabled   = false
  }

  dynamic "notification" {
    for_each = var.alert_email == null ? [] : [var.alert_email]
    content {
      type_name     = "EMAIL"
      email_address = notification.value
      interval_min  = 15
      delay_min     = 0
    }
  }

  dynamic "notification" {
    for_each = var.alert_webhook_url == null ? [] : [1]
    content {
      type_name    = "WEBHOOK"
      webhook_url  = var.alert_webhook_url
      interval_min = 15
      delay_min    = 0
    }
  }
}

resource "mongodbatlas_alert_configuration" "scan_storm" {
  project_id = mongodbatlas_project.this.id
  event_type = "OUTSIDE_METRIC_THRESHOLD"
  enabled    = true

  metric_threshold_config {
    metric_name = "QUERY_TARGETING_SCANNED_OBJECTS_PER_RETURNED"
    operator    = "GREATER_THAN"
    threshold   = 1000
    units       = "RAW"
    mode        = "AVERAGE"
  }

  notification {
    type_name     = "GROUP"
    roles         = ["GROUP_OWNER"]
    interval_min  = 60
    delay_min     = 5
    email_enabled = true
    sms_enabled   = false
  }

  dynamic "notification" {
    for_each = var.alert_email == null ? [] : [var.alert_email]
    content {
      type_name     = "EMAIL"
      email_address = notification.value
      interval_min  = 60
      delay_min     = 5
    }
  }
}

resource "mongodbatlas_alert_configuration" "security_events" {
  for_each   = local.security_events
  project_id = mongodbatlas_project.this.id
  event_type = each.value
  enabled    = true

  notification {
    type_name     = "GROUP"
    roles         = ["GROUP_OWNER"]
    interval_min  = 5
    delay_min     = 0
    email_enabled = true
    sms_enabled   = false
  }

  dynamic "notification" {
    for_each = var.alert_email == null ? [] : [var.alert_email]
    content {
      type_name     = "EMAIL"
      email_address = notification.value
      interval_min  = 5
      delay_min     = 0
    }
  }

  dynamic "notification" {
    for_each = var.alert_webhook_url == null ? [] : [1]
    content {
      type_name    = "WEBHOOK"
      webhook_url  = var.alert_webhook_url
      interval_min = 5
      delay_min    = 0
    }
  }
}

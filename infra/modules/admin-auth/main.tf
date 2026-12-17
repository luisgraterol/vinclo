data "aws_region" "current" {}

# Usuarios del admin. Solo los crea un administrador (no hay registro público). Sin MFA: son
# pocos usuarios internos con contraseña larga y Cognito bloquea los intentos repetidos. El tier
# Essentials queda dentro del free tier de 10.000 usuarios activos al mes.
resource "aws_cognito_user_pool" "this" {
  name                = var.name
  user_pool_tier      = "ESSENTIALS"
  deletion_protection = "ACTIVE"

  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "OFF"

  admin_create_user_config {
    allow_admin_create_user_only = true

    invite_message_template {
      email_subject = "Your Vinclo Ops access"
      email_message = "You have been invited to Vinclo Ops. Sign in at https://www.vinclorealestate.com/admin with the email {username} and the temporary password {####}. You will be asked to choose your own password."
      sms_message   = "Vinclo Ops: username {username}, temporary password {####}"
    }
  }

  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }
}

resource "aws_cognito_user_pool_domain" "this" {
  domain       = var.domain_prefix
  user_pool_id = aws_cognito_user_pool.this.id
}

# Cliente público (sin secreto). El sitio inicia sesión con su propia pantalla de login usando
# USER_PASSWORD_AUTH desde el servidor. El login alojado (OAuth con PKCE) queda habilitado hasta
# que se confirme el nuevo y se pueda retirar.
resource "aws_cognito_user_pool_client" "web" {
  name         = "${var.name}-web"
  user_pool_id = aws_cognito_user_pool.this.id

  generate_secret                      = false
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls                        = var.callback_urls
  logout_urls                          = var.logout_urls

  explicit_auth_flows           = ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  id_token_validity      = var.session_hours
  access_token_validity  = var.session_hours
  refresh_token_validity = 1

  token_validity_units {
    id_token      = "hours"
    access_token  = "hours"
    refresh_token = "days"
  }
}

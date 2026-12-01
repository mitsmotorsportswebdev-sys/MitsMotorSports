// Loads and validates backend environment settings.
// Used by the server entry point, scripts, and tests.
import 'dotenv/config'

export function loadConfig(env = process.env) {
  // MONGODB_URI is the MongoDB connection string; it is required.
  // JWT_SECRET signs tokens; it is required and must be at least 32 characters.
  // CLIENT_URL is the allowed frontend origin; it is required.
  // ADMIN_EMAIL selects the admin account; it is required.
  const required = ['MONGODB_URI', 'JWT_SECRET', 'CLIENT_URL', 'ADMIN_EMAIL']
  for (const name of required) if (!env[name]?.trim()) throw new Error(`${name} is required`)
  if (env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters')
  // PORT selects the listening port; default 5000.
  const port = Number(env.PORT || 5000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535')
  // TRUST_PROXY is the trusted proxy hop count; default 0.
  const trustProxy = Number(env.TRUST_PROXY ?? 0)
  if (!Number.isInteger(trustProxy) || trustProxy < 0) throw new Error('TRUST_PROXY must be a non-negative integer')
  // SESSION_HOURS sets the fixed admin token lifetime; default 8 hours.
  const sessionHours = Number(env.SESSION_HOURS ?? 8)
  if (!Number.isFinite(sessionHours) || sessionHours <= 0) throw new Error('SESSION_HOURS must be a positive number')
  const passwordChangeIpWindowMs = Number(env.ADMIN_PASSWORD_IP_RATE_LIMIT_WINDOW_MS || 900_000)
  const passwordChangeIpLimit = Number(env.ADMIN_PASSWORD_IP_RATE_LIMIT_MAX || 5)
  const passwordChangeAccountWindowMs = Number(env.ADMIN_PASSWORD_ACCOUNT_RATE_LIMIT_WINDOW_MS || 900_000)
  const passwordChangeAccountLimit = Number(env.ADMIN_PASSWORD_ACCOUNT_RATE_LIMIT_MAX || 5)
  for (const [name, value] of [
    ['ADMIN_PASSWORD_IP_RATE_LIMIT_WINDOW_MS', passwordChangeIpWindowMs],
    ['ADMIN_PASSWORD_IP_RATE_LIMIT_MAX', passwordChangeIpLimit],
    ['ADMIN_PASSWORD_ACCOUNT_RATE_LIMIT_WINDOW_MS', passwordChangeAccountWindowMs],
    ['ADMIN_PASSWORD_ACCOUNT_RATE_LIMIT_MAX', passwordChangeAccountLimit],
  ]) {
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`)
  }
  // EVENTS_RATE_LIMIT_WINDOW_MS sets the registration limit window; default 600000 ms.
  const registrationRateWindowMs = Number(env.EVENTS_RATE_LIMIT_WINDOW_MS || 600_000)
  // EVENTS_RATE_LIMIT_MAX sets registrations allowed per window; default 10.
  const registrationRateLimit = Number(env.EVENTS_RATE_LIMIT_MAX || 10)
  if (!Number.isInteger(registrationRateWindowMs) || registrationRateWindowMs <= 0) throw new Error('EVENTS_RATE_LIMIT_WINDOW_MS must be a positive integer')
  if (!Number.isInteger(registrationRateLimit) || registrationRateLimit <= 0) throw new Error('EVENTS_RATE_LIMIT_MAX must be a positive integer')
  // TEAM_RATE_LIMIT_WINDOW_MS sets the public project and legacy read limit window; default 900000 ms.
  const teamRateLimitWindowMs = Number(env.TEAM_RATE_LIMIT_WINDOW_MS || 900_000)
  // TEAM_RATE_LIMIT_MAX sets public project and legacy reads allowed per window; default 300.
  const teamRateLimitMax = Number(env.TEAM_RATE_LIMIT_MAX || 300)
  if (!Number.isInteger(teamRateLimitWindowMs) || teamRateLimitWindowMs <= 0) throw new Error('TEAM_RATE_LIMIT_WINDOW_MS must be a positive integer')
  if (!Number.isInteger(teamRateLimitMax) || teamRateLimitMax <= 0) throw new Error('TEAM_RATE_LIMIT_MAX must be a positive integer')
  // REGISTRATION_RETENTION_DAYS controls automatic expiry; default 90 days.
  const retentionDays = env.REGISTRATION_RETENTION_DAYS === undefined ? 90 : Number(env.REGISTRATION_RETENTION_DAYS)
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) throw new Error('REGISTRATION_RETENTION_DAYS must be an integer from 1 to 3650')
  // NODE_ENV identifies the runtime environment; default development.
  return {
    port, mongoUri: env.MONGODB_URI, jwtSecret: env.JWT_SECRET,
    sessionHours, jwtExpiresIn: `${sessionHours}h`, clientUrl: env.CLIENT_URL,
    adminEmail: env.ADMIN_EMAIL.trim().toLowerCase(), trustProxy, registrationRateWindowMs,
    registrationRateLimit, teamRateLimitWindowMs, teamRateLimitMax, retentionDays,
    passwordChangeIpWindowMs, passwordChangeIpLimit,
    passwordChangeAccountWindowMs, passwordChangeAccountLimit,
    nodeEnv: env.NODE_ENV || 'development',
  }
}

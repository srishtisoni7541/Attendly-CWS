export function validateEnvironment() {
  const required = ['MONGODB_URI', 'JWT_SECRET', 'ADMIN_USERNAME', 'ADMIN_PASSWORD']
  const missing = required.filter((name) => !process.env[name]?.trim())

  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`)
  }

  if (process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters.')
  }

  if (process.env.ADMIN_PASSWORD.length < 10) {
    throw new Error('ADMIN_PASSWORD must contain at least 10 characters.')
  }
}

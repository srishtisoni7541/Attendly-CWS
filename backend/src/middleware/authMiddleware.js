import jwt from 'jsonwebtoken'

function getSecret() {
  return process.env.JWT_SECRET || 'change-this-secret-in-production'
}

export function requireRole(...allowedRoles) {
  return (request, response, next) => {
    const authorization = request.headers.authorization
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null
    if (!token) return response.status(401).json({ error: 'Please log in.' })

    try {
      const payload = jwt.verify(token, getSecret())
      if (!allowedRoles.includes(payload.role)) {
        return response.status(403).json({ error: 'You do not have access to this page.' })
      }
      request.user = payload
      next()
    } catch {
      response.status(401).json({ error: 'Your session has expired. Please log in again.' })
    }
  }
}

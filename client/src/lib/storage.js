const SESSION_KEY = 'attendanceSession'

export const sessionStorage = {
  get() {
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY))
      if (!saved?.user || !saved?.token) return null
      return { user: saved.user, token: saved.token }
    } catch {
      return null
    }
  },
  set(session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      user: session.user,
      token: session.token,
    }))
  },
  clear() {
    localStorage.removeItem(SESSION_KEY)
  },
}

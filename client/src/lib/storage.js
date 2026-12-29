const SESSION_KEY = 'attendanceSession'

export const sessionStorage = {
  get() {
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY))
      if (!saved?.user) return null
      return { user: saved.user, token: null }
    } catch {
      return null
    }
  },
  set(session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ user: session.user }))
  },
  clear() {
    localStorage.removeItem(SESSION_KEY)
  },
}

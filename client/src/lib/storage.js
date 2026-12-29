const SESSION_KEY = 'attendanceSession'

export const sessionStorage = {
  get() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY))
    } catch {
      return null
    }
  },
  set(session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  },
  clear() {
    localStorage.removeItem(SESSION_KEY)
  },
}

export const env = Object.freeze({
  apiUrl: (import.meta.env.VITE_API_URL || '').replace(/\/$/, ''),
  appName: import.meta.env.VITE_APP_NAME || 'Attendly',
})

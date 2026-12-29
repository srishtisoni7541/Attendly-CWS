import { env } from '../config/env.js'

export async function fetchWithRetry(path, options = {}, attempts = 2) {
  let lastError

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fetch(`${env.apiUrl}${path}`, options)
    } catch (error) {
      lastError = error
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 800))
      }
    }
  }

  throw lastError
}

export function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function readJson(response) {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.error || 'Request failed.')
  }
  return data
}

import express from 'express'
import cors from 'cors'
import morgan from 'morgan'
import { attendanceRoutes } from './routes/attendanceRoutes.js'
import { authRoutes } from './routes/authRoutes.js'

export function createApp() {
  const app = express()
  const configuredOrigins = (
    process.env.CORS_ORIGINS ||
    process.env.FRONTEND_URL ||
    ''
  )
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  const allowedOrigins = new Set([
    ...configuredOrigins,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ])

  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin.replace(/\/+$/, ''))) {
        callback(null, true)
        return
      }

      callback(null, false)
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }))
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'))
  app.use(express.json())
  app.use('/api/auth', authRoutes)
  app.use('/api', attendanceRoutes)

  app.use((error, _request, response, _next) => {
    console.error(error)
    response.status(500).json({ error: 'Something went wrong on the server.' })
  })

  return app
}

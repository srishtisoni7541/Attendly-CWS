import express from 'express'
import cors from 'cors'
import morgan from 'morgan'
import mongoose from 'mongoose'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import { attendanceRoutes } from './routes/attendanceRoutes.js'
import { authRoutes } from './routes/authRoutes.js'
import { aiRoutes } from './routes/aiRoutes.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }))
  app.use(cookieParser())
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
    credentials: true,
    origin(origin, callback) {
      const normalizedOrigin = origin?.replace(/\/+$/, '')
      const isVercelPreview = normalizedOrigin &&
        /^https:\/\/attendly-[a-z0-9-]+-srishti-soni-s-projects\.vercel\.app$/.test(normalizedOrigin)

      if (!origin || allowedOrigins.has(normalizedOrigin) || isVercelPreview) {
        callback(null, true)
        return
      }

      callback(null, false)
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }))
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'))
  app.use(express.json({ limit: '32kb' }))
  app.use('/api/auth/login', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Try again later.' },
  }))
  app.get('/api/health', (_request, response) => {
    const connected = mongoose.connection.readyState === 1
    response.status(connected ? 200 : 503).json({
      status: connected ? 'ok' : 'degraded',
      database: connected ? 'connected' : 'disconnected',
    })
  })
  app.get('/', (_request, response) => {
    response.json({
      service: 'Attendly API',
      status: 'running',
      health: '/api/health',
    })
  })
  app.use('/api/auth', authRoutes)
  app.use('/api', attendanceRoutes)
  app.use('/api/ai', aiRoutes)

  app.use((error, _request, response, _next) => {
    console.error(error)
    response.status(500).json({ error: 'Something went wrong on the server.' })
  })

  return app
}

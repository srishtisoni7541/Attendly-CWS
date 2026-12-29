import express from 'express'
import cors from 'cors'
import { attendanceRoutes } from './routes/attendanceRoutes.js'
import { authRoutes } from './routes/authRoutes.js'

export function createApp() {
  const app = express()
  app.use(cors())
  app.use(express.json())
  app.use('/api/auth', authRoutes)
  app.use('/api', attendanceRoutes)

  app.use((error, _request, response, _next) => {
    console.error(error)
    response.status(500).json({ error: 'Something went wrong on the server.' })
  })

  return app
}

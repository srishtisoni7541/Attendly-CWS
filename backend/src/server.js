import 'dotenv/config'
import { createApp } from './app.js'
import { connectDatabase } from './config/database.js'

const port = Number(process.env.PORT || 4000)

async function start() {
  await connectDatabase()
  createApp().listen(port, () => {
    console.log(`Attendance backend running at http://localhost:${port}`)
  })
}

start().catch((error) => {
  console.error('Failed to start backend:', error)
  process.exit(1)
})

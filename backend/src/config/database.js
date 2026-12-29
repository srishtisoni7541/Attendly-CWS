import mongoose from 'mongoose'

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/attendance_app'
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  })
  console.log('MongoDB connected')
}
    
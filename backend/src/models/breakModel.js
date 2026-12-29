import mongoose from 'mongoose'

const breakSchema = new mongoose.Schema({
  employeeName: { type: String, required: true, trim: true },
  type: { type: String, enum: ['Lunch', 'Tea'], required: true },
  date: { type: String, required: true },
  startedAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  durationMinutes: { type: Number, default: 0 },
}, { timestamps: true })

breakSchema.index({ employeeName: 1, date: 1, type: 1, endedAt: 1 })

export const EmployeeBreak = mongoose.model('EmployeeBreak', breakSchema)

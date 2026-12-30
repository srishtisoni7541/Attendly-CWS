import mongoose from 'mongoose'

const attendanceRequestSchema = new mongoose.Schema({
  employeeName: { type: String, required: true, trim: true },
  username: { type: String, required: true, trim: true, lowercase: true },
  branch: { type: String, trim: true, default: '' },
  type: { type: String, enum: ['Leave', 'Half-day'], required: true },
  fromDate: { type: String, required: true },
  toDate: { type: String, required: true },
  reason: { type: String, required: true, trim: true },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
  adminNote: { type: String, trim: true, default: '' },
  reviewedBy: { type: String, trim: true, default: '' },
  reviewedAt: { type: Date, default: null },
}, { timestamps: true })

attendanceRequestSchema.index({ employeeName: 1, fromDate: 1, status: 1 })

export const AttendanceRequest = mongoose.model('AttendanceRequest', attendanceRequestSchema)

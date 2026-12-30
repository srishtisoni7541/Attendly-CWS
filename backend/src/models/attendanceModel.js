import mongoose from 'mongoose'

const attendanceSchema = new mongoose.Schema({
  employeeName: { type: String, required: true, trim: true },
  date: { type: String, required: true },
  checkInAt: { type: Date, default: null },
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  accuracy: { type: Number, default: null },
  distance: { type: Number, default: null },
  status: {
    type: String,
    enum: ['Present', 'Half-day', 'Absent', 'Leave', 'On-duty'],
    default: 'Present',
  },
  section: { type: String, trim: true, default: '' },
  branch: { type: String, trim: true, default: '' },
  reason: { type: String, trim: true, default: '' },
  source: { type: String, enum: ['Check-in', 'Admin', 'Correction'], default: 'Check-in' },
  correctionHistory: [{
    previousStatus: String,
    newStatus: String,
    reason: { type: String, required: true, trim: true },
    correctedBy: { type: String, required: true, trim: true },
    correctedAt: { type: Date, default: Date.now },
  }],
}, {
  timestamps: true,
  toJSON: {
    transform(_document, record) {
      record.id = record._id.toString()
      delete record._id
      delete record.__v
      delete record.createdAt
      delete record.updatedAt
      record.checkInAt = record.checkInAt ? record.checkInAt.toISOString() : null
      return record
    },
  },
})

attendanceSchema.index(
  { employeeName: 1, date: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } },
)

export const Attendance = mongoose.model('Attendance', attendanceSchema)

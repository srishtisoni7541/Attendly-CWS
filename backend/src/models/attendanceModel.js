import mongoose from 'mongoose'

const attendanceSchema = new mongoose.Schema({
  employeeName: { type: String, required: true, trim: true },
  date: { type: String, required: true },
  checkInAt: { type: Date, required: true, default: Date.now },
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
  accuracy: { type: Number, default: null },
  distance: { type: Number, required: true },
}, {
  timestamps: true,
  toJSON: {
    transform(_document, record) {
      record.id = record._id.toString()
      delete record._id
      delete record.__v
      delete record.createdAt
      delete record.updatedAt
      record.checkInAt = record.checkInAt.toISOString()
      return record
    },
  },
})

attendanceSchema.index(
  { employeeName: 1, date: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } },
)

export const Attendance = mongoose.model('Attendance', attendanceSchema)

import mongoose from 'mongoose'

const branchSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true },
  code: { type: String, required: true, unique: true, trim: true, uppercase: true },
  address: { type: String, trim: true, default: '' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true })

branchSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } })

export const Branch = mongoose.model('Branch', branchSchema)

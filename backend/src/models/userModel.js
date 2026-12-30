import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  username: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
  },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['employee', 'admin'], default: 'employee' },
  section: { type: String, trim: true, default: '' },
  branch: { type: String, trim: true, default: '' },
  sectionHistory: [{
    section: { type: String, required: true, trim: true },
    effectiveFrom: { type: String, required: true },
    changedBy: { type: String, trim: true, default: 'Admin' },
    changedAt: { type: Date, default: Date.now },
  }],
  branchHistory: [{
    branch: { type: String, required: true, trim: true },
    previousBranch: { type: String, trim: true, default: '' },
    effectiveFrom: { type: String, required: true },
    reason: { type: String, trim: true, default: '' },
    changedBy: { type: String, trim: true, default: 'Admin' },
    changedAt: { type: Date, default: Date.now },
  }],
}, { timestamps: true })

export const User = mongoose.model('User', userSchema)

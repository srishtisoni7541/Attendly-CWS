import { EmployeeBreak } from '../models/breakModel.js'

export const breakService = {
  async start({ employeeName, type }) {
    if (!['Lunch', 'Tea'].includes(type)) {
      throw Object.assign(new Error('Break type must be Lunch or Tea.'), { status: 400 })
    }
    const now = new Date()
    const date = now.toISOString().slice(0, 10)
    const active = await EmployeeBreak.findOne({ employeeName, date, type, endedAt: null })
    if (active) return { alreadyActive: true, breakRecord: active }

    const breakRecord = await EmployeeBreak.create({
      employeeName,
      type,
      date,
      startedAt: now,
    })
    return { alreadyActive: false, breakRecord }
  },

  async end({ employeeName, type }) {
    if (!['Lunch', 'Tea'].includes(type)) {
      throw Object.assign(new Error('Break type must be Lunch or Tea.'), { status: 400 })
    }
    const now = new Date()
    const date = now.toISOString().slice(0, 10)
    const active = await EmployeeBreak.findOne({ employeeName, date, type, endedAt: null })
    if (!active) throw Object.assign(new Error(`No active ${type.toLowerCase()} break.`), { status: 404 })

    active.endedAt = now
    active.durationMinutes = Math.max(1, Math.round((now - active.startedAt) / 60000))
    await active.save()
    return { breakRecord: active }
  },

  async getMine(employeeName) {
    return EmployeeBreak.find({ employeeName }).sort({ startedAt: -1 })
  },

  async getAll() {
    return EmployeeBreak.find().sort({ startedAt: -1 })
  },
}

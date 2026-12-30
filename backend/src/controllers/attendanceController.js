import { attendanceService } from '../services/attendanceService.js'
import { officeLocation } from '../config/office.js'
import { Attendance } from '../models/attendanceModel.js'
import { User } from '../models/userModel.js'
import { Branch } from '../models/branchModel.js'

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime())
}

export const attendanceController = {
  health(_request, response) {
    response.json({ ok: true, office: officeLocation })
  },

  async checkIn(request, response, next) {
    try {
      const details = request.user.role === 'employee'
        ? { ...request.body, employeeName: request.user.name }
        : request.body
      const result = await attendanceService.checkIn(details)
      response.status(result.alreadyCheckedIn ? 200 : 201).json(result)
    } catch (error) {
      if (error.status) {
        return response.status(error.status).json({
          error: error.message,
          ...(error.reason ? { reason: error.reason } : {}),
          ...(error.distance !== undefined ? { distance: error.distance } : {}),
        })
      }
      next(error)
    }
  },

  async getAll(_request, response, next) {
    try {
      const records = await attendanceService.getAll()
      response.json({ records })
    } catch (error) {
      next(error)
    }
  },

  async getMine(request, response, next) {
    try {
      const records = await attendanceService.getByEmployee(request.user.name)
      response.json({ records })
    } catch (error) {
      next(error)
    }
  },

  async getMySummary(request, response, next) {
    try {
      response.json({
        summary: await attendanceService.getSummary(request.user.name),
      })
    } catch (error) {
      next(error)
    }
  },

  async setException(request, response, next) {
    try {
      const { employeeName, date, status, reason } = request.body
      const branch = (request.body.branch || request.body.section)?.trim()
      const allowedStatuses = ['Present', 'Half-day', 'Absent', 'Leave', 'On-duty']
      if (!employeeName?.trim() || !isValidDate(date) || !allowedStatuses.includes(status)) {
        return response.status(400).json({ error: 'Employee, valid date and attendance status are required.' })
      }
      if (!reason?.trim()) {
        return response.status(400).json({ error: 'A reason is required for attendance exceptions.' })
      }

      const employee = await User.findOne({
        name: employeeName.trim(),
        role: 'employee',
      }).collation({ locale: 'en', strength: 2 })
      if (!employee) return response.status(404).json({ error: 'Employee not found.' })

      const existing = await Attendance.findOne({ employeeName: employee.name, date })
        .collation({ locale: 'en', strength: 2 })
      const previousStatus = existing?.status || 'Present'
      const correction = {
        previousStatus,
        newStatus: status,
        reason: reason.trim(),
        correctedBy: request.user.name || 'Admin',
        correctedAt: new Date(),
      }
      const record = existing
        ? await Attendance.findByIdAndUpdate(existing._id, {
          $set: {
            status,
            reason: reason.trim(),
            branch: branch || employee.branch || employee.section || '',
            source: 'Correction',
          },
          $push: { correctionHistory: correction },
        }, { new: true })
        : await Attendance.create({
          employeeName: employee.name,
          date,
          status,
          reason: reason.trim(),
          branch: branch || employee.branch || employee.section || '',
          source: 'Admin',
        })
      response.json({ record })
    } catch (error) {
      next(error)
    }
  },

  async updateBranch(request, response, next) {
    try {
      const employeeId = request.params.employeeId
      const branch = (request.body.branch || request.body.section)?.trim()
      const effectiveFrom = request.body.effectiveFrom
      const reason = request.body.reason?.trim() || ''
      if (!branch || !isValidDate(effectiveFrom)) {
        return response.status(400).json({ error: 'Branch and effective date are required.' })
      }
      const branchExists = await Branch.findOne({
        name: { $regex: `^${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
        isActive: true,
      })
      if (!branchExists) return response.status(400).json({ error: 'Select an existing branch.' })
      const employee = await User.findById(employeeId)
      if (!employee) return response.status(404).json({ error: 'Employee not found.' })

      const previousBranch = employee.branch || employee.section || ''
      if (effectiveFrom <= new Date().toISOString().slice(0, 10)) {
        employee.branch = branch
      }
      employee.branchHistory.push({
        branch,
        previousBranch,
        effectiveFrom,
        reason,
        changedBy: request.user.name || 'Admin',
        changedAt: new Date(),
      })
      await employee.save()

      await Attendance.updateMany(
        { employeeName: employee.name, date: { $gte: effectiveFrom } },
        { $set: { branch } },
      )
      response.json({
        employee: {
          id: employee._id.toString(),
          name: employee.name,
          username: employee.username,
          branch,
          previousBranch,
          branchHistory: employee.branchHistory,
        },
      })
    } catch (error) {
      next(error)
    }
  },
}

import { attendanceService } from '../services/attendanceService.js'
import { officeLocation } from '../config/office.js'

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
}

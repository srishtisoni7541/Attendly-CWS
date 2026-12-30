import { Router } from 'express'
import { attendanceController } from '../controllers/attendanceController.js'
import { requireRole } from '../middleware/authMiddleware.js'
import { breakController } from '../controllers/breakController.js'

export const attendanceRoutes = Router()

attendanceRoutes.get('/health', attendanceController.health)
attendanceRoutes.post('/attendance/check-in', requireRole('employee'), attendanceController.checkIn)
attendanceRoutes.get('/attendance', requireRole('admin'), attendanceController.getAll)
attendanceRoutes.get('/attendance/me', requireRole('employee'), attendanceController.getMine)
attendanceRoutes.get('/attendance/summary/me', requireRole('employee'), attendanceController.getMySummary)
attendanceRoutes.post('/breaks/start', requireRole('employee'), breakController.start)
attendanceRoutes.post('/breaks/end', requireRole('employee'), breakController.end)
attendanceRoutes.get('/breaks/me', requireRole('employee'), breakController.getMine)
attendanceRoutes.get('/breaks', requireRole('admin'), breakController.getAll)
attendanceRoutes.post('/attendance/exception', requireRole('admin'), attendanceController.setException)
attendanceRoutes.post('/attendance-requests', requireRole('employee'), attendanceController.createRequest)
attendanceRoutes.get('/attendance-requests', requireRole('admin', 'employee'), attendanceController.getRequests)
attendanceRoutes.patch('/attendance-requests/:requestId/decision', requireRole('admin'), attendanceController.decideRequest)

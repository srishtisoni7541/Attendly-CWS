import { Router } from 'express'
import { authController } from '../controllers/authController.js'
import { requireRole } from '../middleware/authMiddleware.js'
import { attendanceController } from '../controllers/attendanceController.js'

export const authRoutes = Router()

authRoutes.post('/login', authController.login)
authRoutes.post('/logout', (request, response) => {
  response.clearCookie('attendanceToken', { path: '/' })
  response.json({ ok: true })
})
authRoutes.post('/employees', requireRole('admin'), authController.register)
authRoutes.get('/employees', requireRole('admin'), authController.listEmployees)
authRoutes.get('/branches', requireRole('admin'), authController.listBranches)
authRoutes.post('/branches', requireRole('admin'), authController.createBranch)
authRoutes.get('/me', requireRole('admin', 'employee'), authController.me)
authRoutes.patch('/employees/:employeeId/branch', requireRole('admin'), attendanceController.updateBranch)
authRoutes.patch('/employees/:employeeId', requireRole('admin'), authController.updateEmployee)

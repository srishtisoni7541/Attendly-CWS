import { Router } from 'express'
import { authController } from '../controllers/authController.js'
import { requireRole } from '../middleware/authMiddleware.js'

export const authRoutes = Router()

authRoutes.post('/login', authController.login)
authRoutes.post('/employees', requireRole('admin'), authController.register)
authRoutes.get('/employees', requireRole('admin'), authController.listEmployees)
authRoutes.get('/me', requireRole('admin', 'employee'), authController.me)

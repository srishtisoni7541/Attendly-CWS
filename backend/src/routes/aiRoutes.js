import { Router } from 'express'
import { requireRole } from '../middleware/authMiddleware.js'
import { aiController } from '../controllers/aiController.js'

export const aiRoutes = Router()

aiRoutes.get('/insights', requireRole('admin', 'employee'), aiController.getInsights)
aiRoutes.post('/chat', requireRole('admin', 'employee'), aiController.chat)

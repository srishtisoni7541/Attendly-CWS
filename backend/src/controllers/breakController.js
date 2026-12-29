import { breakService } from '../services/breakService.js'

export const breakController = {
  async start(request, response, next) {
    try {
      const result = await breakService.start({
        employeeName: request.user.name,
        type: request.body.type,
      })
      response.status(result.alreadyActive ? 200 : 201).json(result)
    } catch (error) {
      if (error.status) return response.status(error.status).json({ error: error.message })
      next(error)
    }
  },

  async end(request, response, next) {
    try {
      const result = await breakService.end({
        employeeName: request.user.name,
        type: request.body.type,
      })
      response.json(result)
    } catch (error) {
      if (error.status) return response.status(error.status).json({ error: error.message })
      next(error)
    }
  },

  async getMine(request, response, next) {
    try {
      response.json({ breaks: await breakService.getMine(request.user.name) })
    } catch (error) {
      next(error)
    }
  },

  async getAll(_request, response, next) {
    try {
      response.json({ breaks: await breakService.getAll() })
    } catch (error) {
      next(error)
    }
  },
}

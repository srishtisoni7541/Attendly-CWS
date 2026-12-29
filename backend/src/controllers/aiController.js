export const aiController = {
  async getInsights(request, response, next) {
    try {
      const { aiService } = await import('../services/aiService.js')
      response.json({ insights: await aiService.getInsights(request.user) })
    } catch (error) {
      next(error)
    }
  },

  async chat(request, response, next) {
    try {
      const message = request.body.message?.trim()
      if (!message) return response.status(400).json({ error: 'Message is required.' })
      if (message.length > 500) return response.status(400).json({ error: 'Message is too long.' })
      const { aiService } = await import('../services/aiService.js')
      response.json(await aiService.chat({ ...request.user, message }))
    } catch (error) {
      next(error)
    }
  },
}

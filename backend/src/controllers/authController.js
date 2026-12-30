import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { User } from '../models/userModel.js'

function getSecret() {
  return process.env.JWT_SECRET
}

export const authController = {
  async register(request, response, next) {
    try {
      const name = request.body.name?.trim()
      const username = request.body.username?.trim().toLowerCase()
      const password = request.body.password
      if (!name || !username || !password) {
        return response.status(400).json({ error: 'Name, username and password are required.' })
      }
      if (password.length < 6) {
        return response.status(400).json({ error: 'Password must be at least 6 characters.' })
      }

      const existing = await User.findOne({ username })
      if (existing) {
        return response.status(409).json({ error: 'This username is already registered.' })
      }

      const passwordHash = await bcrypt.hash(password, 12)
      const user = await User.create({ name, username, passwordHash, role: 'employee' })
      response.status(201).json({
        user: {
          id: user._id.toString(),
          role: user.role,
          name: user.name,
          username: user.username,
          createdAt: user.createdAt,
        },
      })
    } catch (error) {
      next(error)
    }
  },

  async login(request, response, next) {
    try {
      const username = request.body.username?.trim().toLowerCase()
      const password = request.body.password
      if (!username || !password) {
        return response.status(400).json({ error: 'Username and password are required.' })
      }

      let session
      if (
        username === process.env.ADMIN_USERNAME.trim().toLowerCase() &&
        password === process.env.ADMIN_PASSWORD
      ) {
        session = { role: 'admin', name: 'Administrator', username }
      } else {
        const user = await User.findOne({ username })
        if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
          return response.status(401).json({ error: 'Invalid username or password.' })
        }
        session = { role: user.role, name: user.name, username: user.username }
      }

      const token = jwt.sign(session, getSecret(), { expiresIn: '8h' })
      response.cookie('attendanceToken', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        maxAge: 8 * 60 * 60 * 1000,
        path: '/',
      })
      response.json({ token, user: session })
    } catch (error) {
      next(error)
    }
  },

  async listEmployees(_request, response, next) {
    try {
      const employees = await User.find({ role: 'employee' })
        .select('_id name username role createdAt')
        .sort({ createdAt: -1 })
      response.json({
        employees: employees.map((employee) => ({
          id: employee._id.toString(),
          name: employee.name,
          username: employee.username,
          role: employee.role,
          createdAt: employee.createdAt,
        })),
      })
    } catch (error) {
      next(error)
    }
  },

  async me(request, response, next) {
    try {
      if (request.user.role === 'admin') {
        return response.json({
          user: {
            id: 'admin',
            name: request.user.name,
            username: request.user.username,
            role: 'admin',
          },
        })
      }
      const user = await User.findOne({ username: request.user.username })
        .select('_id name username role createdAt')
      if (!user) return response.status(404).json({ error: 'Employee account not found.' })
      response.json({
        user: {
          id: user._id.toString(),
          name: user.name,
          username: user.username,
          role: user.role,
          createdAt: user.createdAt,
        },
      })
    } catch (error) {
      next(error)
    }
  },
}

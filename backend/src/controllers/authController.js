import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { User } from '../models/userModel.js'
import { Branch } from '../models/branchModel.js'

function getSecret() {
  return process.env.JWT_SECRET
}

export const authController = {
  async register(request, response, next) {
    try {
      const name = request.body.name?.trim()
      const username = request.body.username?.trim().toLowerCase()
      const password = request.body.password
      const branch = (request.body.branch || request.body.section)?.trim()
      if (!name || !username || !password) {
        return response.status(400).json({ error: 'Name, username and password are required.' })
      }
      if (branch) {
        const branchExists = await Branch.findOne({
          name: { $regex: `^${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
          isActive: true,
        })
        if (!branchExists) return response.status(400).json({ error: 'Select an existing branch.' })
      }
      if (password.length < 6) {
        return response.status(400).json({ error: 'Password must be at least 6 characters.' })
      }

      const existing = await User.findOne({ username })
      if (existing) {
        return response.status(409).json({ error: 'This username is already registered.' })
      }

      const passwordHash = await bcrypt.hash(password, 12)
      const user = await User.create({
        name,
        username,
        passwordHash,
        role: 'employee',
        branch,
        branchHistory: branch ? [{
          branch,
          effectiveFrom: new Date().toISOString().slice(0, 10),
          changedBy: request.user?.name || 'Admin',
        }] : [],
      })
      response.status(201).json({
        user: {
          id: user._id.toString(),
          role: user.role,
          name: user.name,
          username: user.username,
          createdAt: user.createdAt,
          branch: user.branch || user.section || '',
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
        .select('_id name username role createdAt branch section branchHistory sectionHistory')
        .sort({ createdAt: -1 })
      response.json({
        employees: employees.map((employee) => ({
          id: employee._id.toString(),
          name: employee.name,
          username: employee.username,
          role: employee.role,
          createdAt: employee.createdAt,
          branch: employee.branch || employee.section || '',
          branchHistory: employee.branchHistory?.length ? employee.branchHistory : employee.sectionHistory,
        })),
      })
    } catch (error) {
      next(error)
    }
  },

  async listBranches(_request, response, next) {
    try {
      const branches = await Branch.find({ isActive: true }).sort({ name: 1 })
      response.json({
        branches: branches.map((branch) => ({
          id: branch._id.toString(),
          name: branch.name,
          code: branch.code,
          address: branch.address,
        })),
      })
    } catch (error) {
      next(error)
    }
  },

  async createBranch(request, response, next) {
    try {
      const name = request.body.name?.trim()
      const code = request.body.code?.trim().toUpperCase()
      const address = request.body.address?.trim() || ''
      if (!name || !code) {
        return response.status(400).json({ error: 'Branch name and code are required.' })
      }
      if (!/^[A-Z0-9_-]{2,12}$/.test(code)) {
        return response.status(400).json({ error: 'Branch code must be 2-12 letters, numbers, hyphen or underscore.' })
      }
      const existing = await Branch.findOne({
        $or: [{ name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } }, { code }],
      })
      if (existing) return response.status(409).json({ error: 'This branch name or code already exists.' })
      const branch = await Branch.create({ name, code, address })
      response.status(201).json({
        branch: {
          id: branch._id.toString(),
          name: branch.name,
          code: branch.code,
          address: branch.address,
        },
      })
    } catch (error) {
      next(error)
    }
  },

  async updateEmployee(request, response, next) {
    try {
      const employee = await User.findById(request.params.employeeId)
      if (!employee || employee.role !== 'employee') {
        return response.status(404).json({ error: 'Employee not found.' })
      }
      const name = request.body.name?.trim()
      const username = request.body.username?.trim().toLowerCase()
      const branch = request.body.branch?.trim()
      if (!name || !username) {
        return response.status(400).json({ error: 'Name and username are required.' })
      }
      if (branch) {
        const branchExists = await Branch.findOne({
          name: { $regex: `^${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
          isActive: true,
        })
        if (!branchExists) return response.status(400).json({ error: 'Select an existing branch.' })
      }
      const duplicate = await User.findOne({ username, _id: { $ne: employee._id } })
      if (duplicate) return response.status(409).json({ error: 'This username is already registered.' })
      employee.name = name
      employee.username = username
      employee.branch = branch || ''
      if (request.body.password) {
        if (request.body.password.length < 6) {
          return response.status(400).json({ error: 'Password must be at least 6 characters.' })
        }
        employee.passwordHash = await bcrypt.hash(request.body.password, 12)
      }
      await employee.save()
      response.json({
        employee: {
          id: employee._id.toString(),
          name: employee.name,
          username: employee.username,
          branch: employee.branch,
          branchHistory: employee.branchHistory,
        },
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

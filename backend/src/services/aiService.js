import { Attendance } from '../models/attendanceModel.js'
import { EmployeeBreak } from '../models/breakModel.js'
import { User } from '../models/userModel.js'
import bcrypt from 'bcryptjs'
import { Branch } from '../models/branchModel.js'

function localInsights(records, breaks, employees, scopeName) {
  const today = new Date().toISOString().slice(0, 10)
  const todayRecords = records.filter((record) =>
    record.date === today &&
    (!record.status || record.status === 'Present' || record.status === 'Half-day' || record.status === 'On-duty'),
  )
  const employeeCheckedToday = scopeName
    ? todayRecords.some((record) => record.employeeName.toLowerCase() === scopeName.toLowerCase())
    : false
  const lowAccuracy = records.filter((record) => Number(record.accuracy) > 50)
  const longBreaks = breaks.filter((record) =>
    record.endedAt
      ? record.durationMinutes > 45
      : (Date.now() - new Date(record.startedAt).getTime()) > 45 * 60 * 1000,
  )
  const checkedNames = new Set(todayRecords.map((record) => record.employeeName.toLowerCase()))
  const absentEmployees = employees
    .filter((employee) => !checkedNames.has(employee.name.toLowerCase()))
    .map((employee) => employee.name)
  const anomalies = [
    ...lowAccuracy.slice(-5).map((record) => ({
      type: 'GPS accuracy',
      severity: 'medium',
      employeeName: record.employeeName,
      message: `${record.employeeName} had ±${Math.round(record.accuracy)} m GPS accuracy.`,
    })),
    ...longBreaks.slice(-5).map((record) => ({
      type: 'Long break',
      severity: 'high',
      employeeName: record.employeeName,
      message: `${record.employeeName} has a ${record.durationMinutes || '45+'}-minute ${record.type.toLowerCase()} break.`,
    })),
  ]
  const presentToday = scopeName ? employeeCheckedToday : todayRecords.length
  const summary = scopeName
    ? `${scopeName} ${presentToday ? 'has checked in today' : 'has not checked in today'}. ${lowAccuracy.length} low-accuracy check-ins and ${longBreaks.length} long-break signals were found.`
    : `Today ${presentToday} employee check-ins are recorded. ${absentEmployees.length} employees have not checked in yet; ${anomalies.length} anomalies need review.`

  return {
    summary,
    presentToday,
    absentEmployees,
    anomalies,
    provider: 'local-intelligence',
  }
}

async function aiText(prompt, context) {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return null

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: 'You are an attendance assistant. Use only the supplied JSON context. Be concise, factual, and privacy-aware.',
          },
          { role: 'user', content: `${prompt}\nContext:\n${JSON.stringify(context).slice(0, 12000)}` },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) return null
    const data = await response.json()
    return data.choices?.[0]?.message?.content?.trim() || null
  } catch {
    return null
  }
}

export const aiService = {
  async getInsights({ role, name }) {
    const isEmployee = role === 'employee'
    const [records, breaks, users] = await Promise.all([
      isEmployee
        ? Attendance.find({ employeeName: name }).sort({ checkInAt: -1 }).limit(30)
        : Attendance.find().sort({ checkInAt: -1 }).limit(100),
      isEmployee
        ? EmployeeBreak.find({ employeeName: name }).sort({ startedAt: -1 }).limit(30)
        : EmployeeBreak.find().sort({ startedAt: -1 }).limit(100),
      isEmployee ? [] : User.find({ role: 'employee' }).select('name').lean(),
    ])
    const insights = localInsights(records, breaks, users, isEmployee ? name : null)
    const aiSummary = await aiText(
      isEmployee
        ? 'Summarize this employee attendance status and give one useful next action.'
        : 'Summarize attendance health and list the top 3 actions for the administrator.',
      insights,
    )
    return { ...insights, summary: aiSummary || insights.summary, aiEnabled: Boolean(process.env.OPENAI_API_KEY) }
  },

  async chat({ role, name, message }) {
    const insights = await this.getInsights({ role, name })
    const question = message.trim()
    const normalized = question.toLowerCase().replace(/[?.!]/g, ' ').replace(/\s+/g, ' ').trim()

    if (role === 'admin') {
      const today = new Date().toISOString().slice(0, 10)

      if (/^(open|show|go to|dikhao|dikhaiye|chalo|jao) .*(attendance|dashboard)|^(attendance|dashboard).*(open|show|dikhao|chalo)/.test(normalized)) {
        return {
          answer: 'Opening the attendance dashboard.',
          action: { type: 'navigate', panel: 'attendance' },
        }
      }
      if (/employee.*(list|management|accounts|page|dikhao|dikhana|show|open|jao|chalo|karo)|(?:employee list|employees|karmchari).*(dikhao|dikhana|show|open|jao|chalo|karo)/.test(normalized)) {
        return {
          answer: 'Opening employee management.',
          action: { type: 'navigate', panel: 'employees' },
        }
      }
      if (/^(open|show|go to|dikhao|dikhaiye|chalo|jao) .*(ai|insights)|.*(ai|insights).*(dikhao|dikhaiye|open|show|chalo)/.test(normalized)) {
        return {
          answer: 'Opening AI insights.',
          action: { type: 'navigate', panel: 'ai' },
        }
      }
      if (/export|download.*(attendance|csv)/.test(normalized)) {
        return {
          answer: 'Downloading today’s attendance as a CSV file.',
          action: { type: 'exportAttendance' },
        }
      }
      const createBranchMatch = question.match(/^(?:create|add|banao|banawo)\s+(?:a\s+)?(?:new\s+)?branch\s+(.+?)\s+(?:code|ka code)\s+([a-z0-9_-]+)(?:\s+(?:address|pata)\s+(.+))?$/i)
      if (createBranchMatch) {
        const name = createBranchMatch[1].trim()
        const code = createBranchMatch[2].trim().toUpperCase()
        const address = createBranchMatch[3]?.trim() || ''
        if (!/^[A-Z0-9_-]{2,12}$/.test(code)) return { answer: 'Branch code 2 se 12 letters ya numbers ka hona chahiye.' }
        const existing = await Branch.findOne({
          $or: [{ name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } }, { code }],
        })
        if (existing) return { answer: `Branch "${name}" or code "${code}" already exists.` }
        const branch = await Branch.create({ name, code, address })
        return {
          answer: `${branch.name} branch created successfully with code ${branch.code}.`,
          action: { type: 'refreshBranches' },
        }
      }
      const dateMatch = question.match(/\b(\d{4}-\d{2}-\d{2})\b/)
      const correctionMatch = question.match(/^(?:mark|correct|update|set)\s+(.+?)\s+(?:attendance\s+(?:on|for)\s+)?(?:on\s+)?(\d{4}-\d{2}-\d{2})\s+(?:to|as)\s+(present|half[\s-]?day|absent|leave|on[\s-]?duty)\b/i)
      if (correctionMatch) {
        const employeeName = correctionMatch[1].replace(/\battendance\b/i, '').replace(/^(employee|karmchari)\s+/i, '').trim()
        const date = correctionMatch[2]
        const statusText = correctionMatch[3].toLowerCase()
        const status = statusText.includes('half') ? 'Half-day'
          : statusText === 'present' ? 'Present'
          : statusText === 'absent' ? 'Absent'
          : statusText === 'leave' ? 'Leave'
          : 'On-duty'
        const employee = await User.findOne({
          role: 'employee',
          name: { $regex: employeeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
        }).select('name branch section').lean()
        if (!employee) return { answer: `Employee "${employeeName}" not found.` }
        const reasonMatch = question.match(/(?:reason|because|for)\s+(.+)$/i)
        const reason = reasonMatch?.[1]?.trim() || `Voice correction to ${status}`
        const existing = await Attendance.findOne({ employeeName: employee.name, date })
        const previousStatus = existing?.status || 'Present'
        const correction = {
          previousStatus,
          newStatus: status,
          reason,
          correctedBy: name || 'Admin',
          correctedAt: new Date(),
        }
        if (existing) {
          await Attendance.findByIdAndUpdate(existing._id, {
            $set: { status, reason, branch: employee.branch || employee.section || existing.branch || existing.section || '', source: 'Correction' },
            $push: { correctionHistory: correction },
          })
        } else {
          await Attendance.create({
            employeeName: employee.name,
            date,
            status,
            reason,
            branch: employee.branch || employee.section || '',
            source: 'Admin',
          })
        }
        return {
          answer: `${employee.name} is updated to ${status} for ${date}. Reason: ${reason}.`,
          action: { type: 'refreshAttendance' },
        }
      }
      const branchMatch = question.match(/(?:transfer|change|shift|move)\s+(.+?)\s+(?:branch|office)\s+(?:to|as)\s+(.+?)(?:\s+(?:effective|from)\s+(\d{4}-\d{2}-\d{2}))?$/i)
      if (branchMatch) {
        const employeeName = branchMatch[1].replace(/^(employee|karmchari)\s+/i, '').trim()
        const branch = branchMatch[2].replace(/\s+(?:effective|from)\b.*$/i, '').trim()
        const effectiveFrom = branchMatch[3] || new Date().toISOString().slice(0, 10)
        const reasonMatch = question.match(/(?:reason|because|wajah|kyunki)\s+(.+)$/i)
        const reason = reasonMatch?.[1]?.trim() || ''
        const employee = await User.findOne({
          role: 'employee',
          name: { $regex: employeeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
        })
        if (!employee) return { answer: `Employee "${employeeName}" not found.` }
        const branchExists = await Branch.findOne({
          name: { $regex: `^${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
          isActive: true,
        })
        if (!branchExists) return { answer: `Branch "${branch}" does not exist. Create it first.` }
        const previousBranch = employee.branch || employee.section || ''
        if (effectiveFrom <= new Date().toISOString().slice(0, 10)) {
          employee.branch = branch
        }
        employee.branchHistory.push({
          branch,
          previousBranch,
          effectiveFrom,
          reason,
          changedBy: name || 'Admin',
          changedAt: new Date(),
        })
        await employee.save()
        await Attendance.updateMany(
          { employeeName: employee.name, date: { $gte: effectiveFrom } },
          { $set: { branch } },
        )
        return {
          answer: `${employee.name} transferred to ${branch} branch, effective ${effectiveFrom}.`,
          action: { type: 'refreshEmployees' },
        }
      }
      if (/today.*attendance|attendance.*today|present.*today|who.*checked.*in|aaj.*(attendance|present|update|status)|(?:update|status).*(aaj|today)/.test(normalized)) {
        const records = await Attendance.find({ date: today }).sort({ checkInAt: 1 })
        const employees = await User.find({ role: 'employee' }).select('name').lean()
        const names = records.map((record) => record.employeeName)
        const present = new Set(names.map((employee) => employee.toLowerCase()))
        const absent = employees
          .map((employee) => employee.name)
          .filter((employee) => !present.has(employee.toLowerCase()))
        const answer = names.length
          ? `${names.length} employees are present today: ${names.join(', ')}. ${absent.length ? `Not checked in: ${absent.join(', ')}.` : 'Everyone has checked in.'}`
          : `No employee has checked in today. ${absent.length ? `Absent: ${absent.join(', ')}.` : ''}`
        return { answer, action: { type: 'navigate', panel: 'attendance' } }
      }
      if (/total employees|how many employees|list employees|show all employees|employee.*(list|sari|sab|dikhao|dikhana)|(?:karmchari|employees).*(list|sari|sab|dikhao|dikhana)/.test(normalized)) {
        const employees = await User.find({ role: 'employee' })
          .select('name username')
          .sort({ name: 1 })
          .lean()
        return {
          answer: employees.length
            ? `There are ${employees.length} employees: ${employees.map((employee) => employee.name).join(', ')}.`
            : 'There are no employee accounts yet.',
          action: { type: 'navigate', panel: 'employees' },
        }
      }
      const historyMatch = question.match(/^(?:show|find|dikhao|dikhaiye)\s+(?:(?:branch|transfer)\s+)?(?:history\s+(?:of|for)\s+)?(.+?)(?:\s+(?:branch|transfer)\s+history)?$/i)
      if (historyMatch && /(history|itihas|transfer|transfer history)/i.test(normalized)) {
        const searchName = historyMatch[1].trim()
        const employee = await User.findOne({
          role: 'employee',
          name: { $regex: searchName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' },
        }).select('name branch branchHistory').lean()
        if (!employee) return { answer: `Employee "${searchName}" not found.` }
        if (!employee.branchHistory?.length) {
          return { answer: `${employee.name} has no branch transfer history. Current branch: ${employee.branch || 'not assigned'}.` }
        }
        const timeline = [...employee.branchHistory].reverse().map((item) =>
          `${item.previousBranch ? `${item.previousBranch} to ${item.branch}` : `assigned to ${item.branch}`} effective ${item.effectiveFrom}${item.reason ? `, reason ${item.reason}` : ''}`,
        ).join('. ')
        return {
          answer: `${employee.name}'s branch history: ${timeline}.`,
          action: { type: 'navigate', panel: 'employees' },
        }
      }
      const searchMatch = question.match(/^(?:search|find|show|look up|dhundho|dhoondo|dhoond|dikhao)\s+(?:for\s+)?(?:the\s+)?(?:employee\s+)?(.+?)(?:'s account|employee|ka account|ko)?$/i)
      if (/^(search|find|show|look up|dhundho|dhoondo|dhoond|dikhao)\b/.test(normalized) && searchMatch) {
        const searchName = searchMatch[1].trim()
        const escaped = searchName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const employee = await User.findOne({
          role: 'employee',
          $or: [
            { name: { $regex: escaped, $options: 'i' } },
            { username: { $regex: escaped, $options: 'i' } },
          ],
        }).select('name username createdAt').lean()
        if (!employee) {
          return { answer: `No employee account matched "${searchName}".` }
        }
        const todayRecord = await Attendance.findOne({ employeeName: employee.name, date: today })
        return {
          answer: `${employee.name}'s username is ${employee.username}. They are ${todayRecord ? 'present today' : 'not checked in today'}.`,
          employee,
          action: { type: 'navigate', panel: 'employees' },
        }
      }
      if (/^(create|add|banao|banawo|naya employee|new employee)|(?:employee|karmchari).*(banao|banawo|banaiye|create|add|karo)\b/i.test(question)) {
        const usernameMatch = question.match(/(?:username|user name|email|mail)\s*(?:is|hai|:|-)?\s*([a-z0-9._@-]+)/i)
        const passwordMatch = question.match(/(?:password|pass|pwd)\s*(?:is|hai|:|-)?\s*([^\s,.]+)/i)
        const branchMatch = question.match(/(?:branch|office)\s*(?:is|hai|:|-)?\s*([a-z0-9 -]+?)(?=\s+(?:email|mail|username|password|pass|pwd)\b|$)/i)
        const nameMatch = question.match(/(?:name|naam)\s*(?:is|hai|:|-)?\s*(.+?)(?=\s+(?:email|mail|username|user name|password|pass|pwd)\b|$)/i)
        let employeeName = nameMatch?.[1]?.replace(/\b(?:named|called)\b/gi, '').trim()

        if (!employeeName) {
          let remainder = question
            .replace(/^(?:create|add|banao|banawo|naya|new)\s*/i, '')
            .replace(/^(?:employee|karmchari)\s*(?:create|banao|banawo|banaiye|karo|add|naya)?\s*/i, '')
            .replace(/^(?:ko|ka|ki)\s*/i, '')
          const restName = remainder.match(/^(.+?)(?=\s+(?:email|mail|username|user name|password|pass|pwd)\b|$)/i)
          employeeName = restName?.[1]
            ?.replace(/^(?:name|naam)\s*(?:is|hai|:|-)?\s*/i, '')
            .replace(/\s+(?:ka|ki|ko)?\s*(?:email|mail|username|password|pass)\b.*$/i, '')
            .replace(/[,.]$/, '')
            .trim()
        }

        const username = usernameMatch?.[1]?.trim().toLowerCase() || ''
        const password = passwordMatch?.[1]?.trim() || ''

        if (!employeeName || !username || !password) {
          return {
            answer: `Employee creation page khol raha hoon. ${!employeeName ? 'Name, ' : ''}${!username ? 'email/username, ' : ''}${!password ? 'password ' : ''}bolkar values fill kar sakte ho.`,
            action: {
              type: 'employeeCreateForm',
              name: employeeName || '',
              username,
              password,
              branch: branchMatch?.[1]?.trim() || '',
            },
          }
        }
        if (password.length < 6) {
          return { answer: 'The employee password must be at least 6 characters.' }
        }
        const existing = await User.findOne({ username })
        if (existing) {
          return { answer: `An employee account with username ${username} already exists.` }
        }
        const passwordHash = await bcrypt.hash(password, 12)
        const employee = await User.create({
          name: employeeName,
          username,
          passwordHash,
          role: 'employee',
          branch: branchMatch?.[1]?.trim() || '',
          branchHistory: branchMatch?.[1]?.trim() ? [{
            branch: branchMatch[1].trim(),
            effectiveFrom: new Date().toISOString().slice(0, 10),
            changedBy: name || 'Admin',
          }] : [],
        })
        return {
          answer: `Employee ${employee.name} was created successfully with username ${employee.username}.`,
          action: { type: 'employeeCreated', employee: { name: employee.name, username: employee.username } },
        }
      }
    }

    let answer = `I analyzed your ${role === 'admin' ? 'organization' : 'attendance'}: ${insights.summary}`

    if (/absent|present|today|attendance/i.test(question)) {
      answer = role === 'admin'
        ? `Today, ${insights.presentToday} employee check-ins are recorded. Not checked in: ${insights.absentEmployees.slice(0, 10).join(', ') || 'No one'}.`
        : `Your current status: ${insights.presentToday ? 'you have checked in today' : 'you have not checked in today'}.`
    } else if (/break|lunch|tea/i.test(question)) {
      answer = insights.anomalies.some((item) => item.type === 'Long break')
        ? 'There are long-break signals in the recent activity. Review the break duration before taking action.'
        : 'No unusually long breaks were detected in the recent activity.'
    } else if (/anomal|risk|accuracy|gps/i.test(question)) {
      answer = insights.anomalies.length
        ? `I found ${insights.anomalies.length} anomaly signals: ${insights.anomalies.slice(0, 3).map((item) => item.message).join(' ')}`
        : 'No attendance anomalies were detected in the recent activity.'
    }

    const aiAnswer = await aiText(question, { role, name, insights })
    return { answer: aiAnswer || answer }
  },
}

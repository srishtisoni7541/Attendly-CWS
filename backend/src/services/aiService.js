import { Attendance } from '../models/attendanceModel.js'
import { EmployeeBreak } from '../models/breakModel.js'
import { User } from '../models/userModel.js'
import bcrypt from 'bcryptjs'

function localInsights(records, breaks, employees, scopeName) {
  const today = new Date().toISOString().slice(0, 10)
  const todayRecords = records.filter((record) => record.date === today)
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

      if (/^(open|show|go to) (the )?(attendance|dashboard)/.test(normalized)) {
        return {
          answer: 'Opening the attendance dashboard.',
          action: { type: 'navigate', panel: 'attendance' },
        }
      }
      if (/^(open|show|go to) (the )?(employee|employees|employee management|employee accounts)/.test(normalized)) {
        return {
          answer: 'Opening employee management.',
          action: { type: 'navigate', panel: 'employees' },
        }
      }
      if (/^(open|show|go to) (the )?(ai|ai insights|insights)/.test(normalized)) {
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
      if (/today.*attendance|attendance.*today|present.*today|who.*checked.*in/.test(normalized)) {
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
      if (/total employees|how many employees|list employees|show all employees/.test(normalized)) {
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
      const searchMatch = question.match(/^(?:search|find|show|look up)\s+(?:for\s+)?(?:the\s+)?(?:employee\s+)?(.+?)(?:'s account)?$/i)
      if (/^(search|find|show|look up) /.test(normalized) && searchMatch) {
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
      if (/^(create|add)\s+(?:an?\s+)?(?:new\s+)?employee\b/i.test(question)) {
        const usernameMatch = question.match(/(?:username|user name|email)\s+(?:is\s+)?([a-z0-9._@-]+)/i)
        const passwordMatch = question.match(/(?:password|pwd)\s+(?:is\s+)?([^\s,.]+)/i)
        const nameMatch = question.match(/(?:^.*?\bemployee\b)\s+(.+?)(?:\s+(?:username|user name|email|password)\b|$)/i)
        const employeeName = nameMatch?.[1]?.replace(/\s+(?:named|called)\s+/i, ' ').trim()
        const missing = []
        if (!employeeName) missing.push('name')
        if (!usernameMatch) missing.push('username')
        if (!passwordMatch) missing.push('password')
        if (missing.length) {
          return {
            answer: `Please provide the employee ${missing.join(', ')}. Example: create employee Rahul Sharma, username rahul, password Rahul123.`,
          }
        }
        if (passwordMatch[1].length < 6) {
          return { answer: 'The employee password must be at least 6 characters.' }
        }
        const username = usernameMatch[1].trim().toLowerCase()
        const existing = await User.findOne({ username })
        if (existing) {
          return { answer: `An employee account with username ${username} already exists.` }
        }
        const passwordHash = await bcrypt.hash(passwordMatch[1], 12)
        const employee = await User.create({
          name: employeeName,
          username,
          passwordHash,
          role: 'employee',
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

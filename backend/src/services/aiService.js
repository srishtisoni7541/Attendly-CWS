import { Attendance } from '../models/attendanceModel.js'
import { EmployeeBreak } from '../models/breakModel.js'
import { User } from '../models/userModel.js'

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

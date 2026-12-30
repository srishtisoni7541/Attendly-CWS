import { Attendance } from '../models/attendanceModel.js'
import { officeLocation } from '../config/office.js'

function distanceInMeters(point, office) {
  const earthRadius = 6371000
  const radians = (degrees) => degrees * Math.PI / 180
  const latDiff = radians(office.latitude - point.latitude)
  const lngDiff = radians(office.longitude - point.longitude)
  const lat1 = radians(point.latitude)
  const lat2 = radians(office.latitude)
  const value =
    Math.sin(latDiff / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(lngDiff / 2) ** 2
  return Math.round(2 * earthRadius * Math.asin(Math.sqrt(value)))
}

export const attendanceService = {
  async checkIn({ employeeName, latitude, longitude, accuracy }) {
    const cleanName = employeeName?.trim()
    if (!cleanName) throw Object.assign(new Error('Employee name is required.'), { status: 400 })
    if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
      throw Object.assign(new Error('Valid location coordinates are required.'), { status: 400 })
    }

    const point = { latitude: Number(latitude), longitude: Number(longitude) }
    const reportedAccuracy = Number(accuracy)
    if (Number.isFinite(reportedAccuracy) && reportedAccuracy > 150) {
      throw Object.assign(
        new Error(`Location accuracy is ±${Math.round(reportedAccuracy)} m. Move outdoors or enable high-accuracy GPS before checking in.`),
        { status: 403, distance: null, reason: 'LOW_LOCATION_ACCURACY' },
      )
    }
    const distance = distanceInMeters(point, officeLocation)
    if (distance > officeLocation.radiusMeters) {
      throw Object.assign(
        new Error(`You are ${distance} m from the office. Move within the 15 m geofence.`),
        { status: 403, distance },
      )
    }

    const now = new Date()
    const date = now.toISOString().slice(0, 10)
    const existing = await Attendance.findOne({
      employeeName: cleanName,
      date,
    }).collation({ locale: 'en', strength: 2 })
    if (existing) {
      existing.distance = distance
      return { alreadyCheckedIn: true, record: existing }
    }

    try {
      const record = await Attendance.create({
        employeeName: cleanName,
        date,
        checkInAt: now,
        latitude: point.latitude,
        longitude: point.longitude,
        accuracy: Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
        distance,
      })
      return { alreadyCheckedIn: false, record }
    } catch (error) {
      if (error.code === 11000) {
        const record = await Attendance.findOne({ employeeName: cleanName, date })
          .collation({ locale: 'en', strength: 2 })
        return { alreadyCheckedIn: true, record }
      }
      throw error
    }
  },

  async getAll() {
    return Attendance.find().sort({ checkInAt: -1 })
  },

  async getByEmployee(employeeName) {
    return Attendance.find({ employeeName })
      .collation({ locale: 'en', strength: 2 })
      .sort({ checkInAt: -1 })
  },

  async getSummary(employeeName) {
    const records = await Attendance.find({ employeeName })
      .collation({ locale: 'en', strength: 2 })
      .sort({ checkInAt: -1 })

    const today = new Date().toISOString().slice(0, 10)
    const monthPrefix = today.slice(0, 7)
    const presentRecords = records.filter((record) =>
      !record.status || record.status === 'Present' || record.status === 'Half-day' || record.status === 'On-duty',
    )
    const monthlyRecords = presentRecords.filter((record) => record.date.startsWith(monthPrefix))
    const distinctDates = [...new Set(presentRecords.map((record) => record.date))].sort().reverse()
    let streak = 0
    const cursor = new Date(`${today}T00:00:00.000Z`)
    if (distinctDates[0] !== today) cursor.setUTCDate(cursor.getUTCDate() - 1)
    for (const date of distinctDates) {
      if (date === cursor.toISOString().slice(0, 10)) {
        streak += 1
        cursor.setUTCDate(cursor.getUTCDate() - 1)
      } else if (date < cursor.toISOString().slice(0, 10)) {
        break
      }
    }

    const checkedToday = presentRecords.some((record) => record.date === today)
    const lowAccuracyCount = records.filter((record) => record.accuracy && record.accuracy > 50).length
    const reliability = records.length
      ? Math.max(0, Math.round(100 - (lowAccuracyCount / records.length) * 100))
      : 100

    return {
      totalCheckIns: presentRecords.length,
      monthlyCheckIns: monthlyRecords.length,
      streak,
      checkedToday,
      reliability,
      lowAccuracyCount,
    }
  },
}

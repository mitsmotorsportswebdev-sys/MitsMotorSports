// Recomputes expireAt for registrations; run with npm run refresh-expiry.
// Updates registrations using each event date and REGISTRATION_RETENTION_DAYS.
// Requires MONGODB_URI, JWT_SECRET, CLIENT_URL, ADMIN_EMAIL; retention defaults to 90 days.
import 'dotenv/config'
import mongoose from 'mongoose'
import { Event, Registration } from '../models/events-model.js'
import { loadConfig } from '../config.js'
import { registrationExpiry } from '../utils/event-utils.js'

export async function refreshExpiry({ EventModel = Event, RegistrationModel = Registration, retentionDays }) {
  const events = await EventModel.find({}, { _id: 1, eventDate: 1 })
  let refreshed = 0
  for (const event of events) {
    const result = await RegistrationModel.updateMany(
      { event: event._id },
      { expireAt: registrationExpiry(event.eventDate, retentionDays) },
    )
    refreshed += result.matchedCount ?? result.n
  }
  console.log(`Refreshed expiry for ${refreshed} registrations.`)
  return refreshed
}

if (process.argv[1] && /(?:^|[\\/])server[\\/]scripts[\\/]refresh-expiry\.js$/.test(process.argv[1])) {
  const config = loadConfig()
  await mongoose.connect(config.mongoUri)
  try {
    await refreshExpiry({ retentionDays: config.retentionDays })
  } finally {
    await mongoose.disconnect()
  }
}

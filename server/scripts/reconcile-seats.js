// Recomputes event seat counters; safe to run repeatedly from registration data.
// Requires MONGODB_URI, JWT_SECRET, CLIENT_URL, and ADMIN_EMAIL.
import 'dotenv/config'
import mongoose from 'mongoose'
import { loadConfig } from '../config.js'
import { reconcileReservedSeats } from '../utils/reconcile-seats.js'

const config = loadConfig()
await mongoose.connect(config.mongoUri)
try {
  const reconciled = await reconcileReservedSeats()
  console.log(`Reconciled reserved seats for ${reconciled} events.`)
} finally {
  await mongoose.disconnect()
}

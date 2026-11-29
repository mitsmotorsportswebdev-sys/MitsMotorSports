// Removes the Alumni project page and its related records; run with npm run reset-alumni -- --yes.
// Deletes Alumni projects, groups, members, and their referenced images; requires --yes.
// Requires MONGODB_URI, JWT_SECRET, CLIENT_URL, and ADMIN_EMAIL.
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import { loadConfig } from '../config.js'
import { resetAlumniPage } from './seed-alumni.js'

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig()
  if (process.argv[2] !== '--yes') throw new Error('This deletes only alumni page data. Re-run with --yes to continue.')
  try {
    await mongoose.connect(config.mongoUri)
    console.log(`Reset complete: ${JSON.stringify(await resetAlumniPage())}`)
  } catch (error) {
    console.error(error?.stack || error)
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}

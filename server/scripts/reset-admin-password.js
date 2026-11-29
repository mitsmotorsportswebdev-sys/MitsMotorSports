// Prompts for a new admin password; run with npm run reset-admin-password.
// Updates the admin password hash and password-change timestamp; it does not delete records.
// Requires MONGODB_URI, JWT_SECRET, CLIENT_URL, and ADMIN_EMAIL; password is stored as a hash.
import mongoose from 'mongoose'
import { loadConfig } from '../config.js'
import { Admin } from '../models/admin-model.js'
import { promptPassword } from '../utils/password.js'
import { resetAdminPassword } from '../utils/provision.js'

const config = loadConfig()
await mongoose.connect(config.mongoUri)
try {
  await resetAdminPassword({ Admin, config, password: await promptPassword('New admin password: ') })
  console.log('Admin password reset.')
} finally {
  await mongoose.disconnect()
}

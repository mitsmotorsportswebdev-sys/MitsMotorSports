// Prompts for and creates the admin account; run with npm run setup-admin.
// Inserts an admin record with a password hash; refuses when an admin already exists.
// Requires MONGODB_URI, JWT_SECRET, CLIENT_URL, and ADMIN_EMAIL; password is stored as a hash.
import mongoose from 'mongoose'
import { loadConfig } from '../config.js'
import { Admin } from '../models/admin-model.js'
import { promptPassword } from '../utils/password.js'
import { setupAdmin } from '../utils/provision.js'

const config = loadConfig()
await mongoose.connect(config.mongoUri)
try {
  await setupAdmin({ Admin, config, password: await promptPassword('New admin password: ') })
  console.log('Admin created.')
} finally {
  await mongoose.disconnect()
}

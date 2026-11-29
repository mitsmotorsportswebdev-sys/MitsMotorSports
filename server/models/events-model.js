// Defines event and registration records used by app.js and event tests.
// Unique event/email and TTL indexes enforce per-event uniqueness and expiry.
import mongoose from 'mongoose'

const memberSchema = new mongoose.Schema({
  fullName: { type: String, required: true },
  department: { type: String },
  year: { type: Number, required: true },
  collegeId: { type: String },
}, { _id: false })

const eventSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 180 },
  description: { type: String, required: true, maxlength: 3000 },
  image: { type: String, required: true },
  eventDate: { type: String, required: true },
  time: { type: String, required: true, maxlength: 80 },
  venue: { type: String, required: true, maxlength: 180 },
  allowedYears: { type: [Number], required: true, default: [1, 2, 3, 4] },
  // Capacity is measured in students and capped at 100,000.
  seatLimit: { type: Number, required: true, min: 1, max: 100000 },
  reservedSeats: { type: Number, required: true, min: 0, default: 0 },
  closingAt: { type: Date, required: true },
  published: { type: Boolean, default: false },
  registrationOpen: { type: Boolean, default: true },
  participation: { type: String, enum: ['individual', 'group'], required: true },
  minTeamSize: { type: Number },
  maxTeamSize: { type: Number },
  collegeOnly: { type: Boolean, default: true },
}, { timestamps: true, versionKey: false })

const registrationSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  fullName: { type: String, required: true },
  email: { type: String, required: true, trim: true, lowercase: true },
  mobile: { type: String, required: true },
  department: { type: String },
  year: { type: Number, required: true },
  collegeId: { type: String },
  collegeName: { type: String },
  teamName: { type: String },
  members: { type: [memberSchema] },
  // Seat totals include the registrant and every member of a group.
  headcount: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['pending', 'approved'], default: 'pending' },
  registeredAt: { type: Date, default: Date.now },
  expireAt: { type: Date },
}, { versionKey: false })

// Prevents the same normalized email from registering twice for one event.
registrationSchema.index({ event: 1, email: 1 }, { unique: true })
// TTL expiry follows the event date plus retention, so expired registrations need no seat release.
registrationSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 })

export const Event = mongoose.models.Event || mongoose.model('Event', eventSchema)
export const Registration = mongoose.models.Registration || mongoose.model('Registration', registrationSchema)

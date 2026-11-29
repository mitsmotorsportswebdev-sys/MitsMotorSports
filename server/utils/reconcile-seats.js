// Recomputes event seat counters from the authoritative registration documents.
import { Event, Registration } from '../models/events-model.js'

export async function reconcileReservedSeats({ EventModel = Event, RegistrationModel = Registration, eventId } = {}) {
  const events = await EventModel.find(eventId ? { _id: eventId } : {}, { _id: 1 })
  if (events.length === 0) return 0

  const eventIds = events.map((event) => event._id)
  const totals = await RegistrationModel.aggregate([
    { $match: { event: { $in: eventIds } } },
    { $group: { _id: '$event', reservedSeats: { $sum: '$headcount' } } },
  ])
  const seatsByEvent = new Map(totals.map((total) => [String(total._id), total.reservedSeats]))

  // Write zero for events with no registrations and migrate events missing the counter.
  await EventModel.bulkWrite(events.map((event) => ({
    updateOne: {
      filter: { _id: event._id },
      update: { $set: { reservedSeats: seatsByEvent.get(String(event._id)) || 0 } },
    },
  })))
  return events.length
}

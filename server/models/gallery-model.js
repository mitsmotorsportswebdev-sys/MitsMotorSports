// Defines gallery cards used by the gallery routes and tests.
// Each card is limited to six database-stored image references.
import mongoose from 'mongoose'

const gallerySchema = new mongoose.Schema({
  program: { type: String, enum: ['gkdc', 'fkdc', 'baja'], required: true },
  number: { type: Number, required: true, min: 1, index: true },
  title: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, required: true, maxlength: 120 },
  caption: { type: String, maxlength: 200 },
  year: { type: Number, min: 2000, max: 2100 },
  photos: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'TeamImage' }], validate: { validator: (value) => value.length <= 6, message: 'A maximum of 6 photos is allowed.' }, default: [] },
  published: { type: Boolean, default: true },
}, { timestamps: true })

gallerySchema.index({ program: 1, number: 1 }, { unique: true })

export const Gallery = mongoose.models.Gallery || mongoose.model('Gallery', gallerySchema)

// Seeds gallery cards from src/data/gallery.ts; run with npm run seed-gallery.
// Inserts missing program/number cards and skips existing ones; reruns can restore deleted cards.
// Requires MONGODB_URI, JWT_SECRET, CLIENT_URL, and ADMIN_EMAIL.
import fs from 'node:fs/promises'
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import { loadConfig } from '../config.js'
import { Gallery } from '../models/gallery-model.js'

function literal(source, marker) {
  const start = source.indexOf(marker)
  if (start < 0) throw new Error(`Could not find ${marker}`)
  const begin = source.indexOf('[', source.indexOf('=', start))
  let depth = 0
  let quote = null
  for (let index = begin; index < source.length; index += 1) {
    const character = source[index]
    if (quote) {
      if (character === quote && source[index - 1] !== '\\') quote = null
      continue
    }
    if (character === "'" || character === '"' || character === '`') { quote = character; continue }
    if (character === '[') depth += 1
    if (character === ']' && --depth === 0) return Function(`return ${source.slice(begin, index + 1)}`)()
  }
  throw new Error(`Could not parse ${marker}`)
}

export async function buildGallerySeedPlan(sourcePath = new URL('../../src/data/gallery.ts', import.meta.url)) {
  const source = await fs.readFile(sourcePath, 'utf8')
  const entries = literal(source, 'export const galleryItems')
  return entries.map((entry) => ({
    program: entry.category,
    number: entry.displayOrder,
    title: entry.title,
    description: entry.description,
    ...(entry.caption ? { caption: entry.caption } : {}),
    ...(entry.year ? { year: entry.year } : {}),
    published: entry.active,
    photos: [],
  }))
}

export async function seedGalleryPage({ GalleryModel = Gallery } = {}) {
  const plan = await buildGallerySeedPlan()
  let inserted = 0
  for (const entry of plan) {
    if (await GalleryModel.exists({ program: entry.program, number: entry.number })) continue
    await GalleryModel.create(entry)
    inserted += 1
  }
  return { total: plan.length, inserted, skipped: plan.length - inserted }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig()
  try {
    await mongoose.connect(config.mongoUri)
    console.log(`Database: ${mongoose.connection.name}`)
    console.log(`Seed complete: gallery (${JSON.stringify(await seedGalleryPage())})`)
  } catch (error) {
    console.error(error?.stack || error)
    process.exitCode = 1
  } finally {
    await mongoose.disconnect()
  }
}

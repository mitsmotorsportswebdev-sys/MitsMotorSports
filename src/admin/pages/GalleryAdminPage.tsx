// Serves /admin/gallery; uses the gallery-card and gallery-photo admin endpoints.
// Cards are loaded and numbered per program, and the browser prepares photos below 380 KB before upload.
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ImagePlus, LoaderCircle, Pencil, Plus, Save, Trash2, Upload, X } from 'lucide-react'
import { ApiError, adminApi, resolveImageUrl } from '../services/api'
import type { GalleryItem } from '../types'

type Program = GalleryItem['program']
type Draft = { number: string; title: string; description: string; caption: string; year: string; published: boolean }
const programs: Array<{ id: Program; label: string }> = [
  { id: 'gkdc', label: 'GKDC Season 12' },
  { id: 'fkdc', label: 'FKDC Season 7' },
  { id: 'baja', label: 'SAE Baja 2026' },
]

function message(error: unknown) { return error instanceof ApiError ? error.message : 'Unable to complete the request.' }
// Supplies the optional card fields as editable strings while preserving publication state.
function draftFrom(item?: GalleryItem): Draft {
  return { number: item ? String(item.number) : '', title: item?.title || '', description: item?.description || '', caption: item?.caption || '', year: item?.year ? String(item.year) : '', published: item?.published ?? true }
}
function FieldError({ errors, field }: { errors: Record<string, string[]>; field: string }) {
  return <>{errors[field]?.map((item) => <small className="admin-field-error" key={item}>{item}</small>)}</>
}

// Resizes photos to at most 1600 pixels on the longest side and encodes them under the upload size limit.
async function preparePhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Only JPEG, PNG, or WebP images are accepted.')
  const source = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale)); canvas.height = Math.max(1, Math.round(source.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to prepare the image.')
  context.drawImage(source, 0, 0, canvas.width, canvas.height); source.close()
  for (let quality = 0.85; quality >= 0.35; quality -= 0.05) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob && blob.size < 380 * 1024) return new File([blob], 'gallery-photo.webp', { type: 'image/webp' })
  }
  for (let quality = 0.85; quality >= 0.35; quality -= 0.05) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size < 380 * 1024) return new File([blob], 'gallery-photo.jpg', { type: 'image/jpeg' })
  }
  throw new Error('This image could not be compressed below 380 KB.')
}

export default function GalleryAdminPage() {
  const [program, setProgram] = useState<Program>('gkdc')
  const [items, setItems] = useState<GalleryItem[]>([])
  const [editing, setEditing] = useState<GalleryItem | null | undefined>(undefined)
  const [draft, setDraft] = useState<Draft>(draftFrom())
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyPhoto, setBusyPhoto] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const label = programs.find((item) => item.id === program)?.label
  const visibleItems = useMemo(() => [...items].sort((a, b) => a.number - b.number), [items])

  // The backend's unique card number is scoped by program, so each tab loads its own cards.
  async function load() {
    setLoading(true)
    try { setItems(await adminApi.getGallery(program)) } catch (err) { setError(message(err)) } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [program])

  function openCreate() { setEditing(null); setDraft(draftFrom()); setErrors({}); setError('') }
  function openEdit(item: GalleryItem) { setEditing(item); setDraft(draftFrom(item)); setErrors({}); setError('') }
  function update<K extends keyof Draft>(key: K, value: Draft[K]) { setDraft((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: [] })); setError('') }
  function payload() {
    return {
      program,
      number: Number(draft.number),
      title: draft.title.trim(),
      description: draft.description.trim(),
      ...(draft.caption.trim() ? { caption: draft.caption.trim() } : {}),
      ...(draft.year.trim() ? { year: Number(draft.year) } : {}),
      published: draft.published,
    }
  }
  // Treats a duplicate number separately so its validation message stays beside the number field.
  async function save(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(''); setErrors({})
    try {
      const saved = editing ? await adminApi.updateGallery(editing.id, payload()) : await adminApi.createGallery(payload())
      setEditing(saved); setDraft(draftFrom(saved)); await load()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setErrors({ number: [err.message] })
        setError('')
      } else {
        setError(err instanceof ApiError && err.fields && Object.keys(err.fields).length ? '' : message(err))
        if (err instanceof ApiError) setErrors(err.fields || {})
      }
    } finally { setSaving(false) }
  }
  async function toggle(item: GalleryItem) {
    try { await adminApi.updateGallery(item.id, { published: !item.published }); await load() } catch (err) { setError(message(err)) }
  }
  // Removes a card only after warning that its photos are also deleted.
  async function remove(item: GalleryItem) {
    if (!window.confirm(`Delete "${item.title}" and all its photos?`)) return
    try { await adminApi.deleteGallery(item.id); await load() } catch (err) { setError(message(err)) }
  }
  // Processes selected files one at a time so each server response updates the current photo count.
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!editing) return
    for (const file of files) {
      const current = items.find((item) => item.id === editing.id) || editing
      if (current.photos.length >= 6) { setError('Maximum 6 photos.'); break }
      setBusyPhoto(file.name); setError('')
      try { await adminApi.addGalleryPhoto(editing.id, await preparePhoto(file)); const refreshed = await adminApi.getGallery(program); setItems(refreshed); setEditing(refreshed.find((item) => item.id === editing.id) || editing) } catch (err) { setError(message(err)); break } finally { setBusyPhoto(null) }
    }
  }
  async function removePhoto(photoId: string) {
    if (!editing || !window.confirm('Remove this photo?')) return
    try { const updated = await adminApi.deleteGalleryPhoto(editing.id, photoId); setEditing(updated); setItems((current) => current.map((item) => item.id === updated.id ? updated : item)) } catch (err) { setError(message(err)) }
  }
  async function cover(photoId: string) {
    if (!editing) return
    try { const updated = await adminApi.coverGalleryPhoto(editing.id, photoId); setEditing(updated); setItems((current) => current.map((item) => item.id === updated.id ? updated : item)) } catch (err) { setError(message(err)) }
  }

  if (editing !== undefined) return <section className="admin-page">
    <div className="admin-page-heading"><div><button className="admin-back-link" onClick={() => setEditing(undefined)}>Gallery</button><h2>{editing ? 'Edit gallery card' : 'Add gallery card'}</h2></div></div>
    {!error && <></>}{error && <div className="admin-alert admin-alert-error">{error}</div>}
    <form className="admin-form gallery-form" onSubmit={(event) => void save(event)}>
      <label>Program<select value={program} disabled><option value={program}>{label}</option></select></label>
      <label>Number<input type="number" min="1" step="1" required value={draft.number} onChange={(event) => update('number', event.target.value)} /><small>Whole number, unique within this program.</small><FieldError errors={errors} field="number" /></label>
      <label>Title<input maxLength={80} required value={draft.title} onChange={(event) => update('title', event.target.value)} /><small>{draft.title.length}/80</small><FieldError errors={errors} field="title" /></label>
      <label>Tagline<textarea maxLength={120} required value={draft.description} onChange={(event) => update('description', event.target.value)} /><small>{draft.description.length}/120</small><FieldError errors={errors} field="description" /></label>
      <label>Caption <span>(optional)</span><textarea maxLength={200} value={draft.caption} onChange={(event) => update('caption', event.target.value)} /><small>{draft.caption.length}/200</small><FieldError errors={errors} field="caption" /></label>
      <label>Year <span>(optional)</span><input type="number" min="2000" max="2100" step="1" value={draft.year} onChange={(event) => update('year', event.target.value)} /><small>2000–2100</small><FieldError errors={errors} field="year" /></label>
      <label className="admin-check"><input type="checkbox" checked={draft.published} onChange={(event) => update('published', event.target.checked)} /> Published</label>
      {editing && <fieldset className="gallery-photo-fieldset"><legend>Photos ({editing.photos.length}/6)</legend><div className="gallery-photo-grid">{editing.photos.map((photo, index) => <div className="gallery-photo-slot" key={photo}><img src={resolveImageUrl(photo)} alt="" /><span className="gallery-cover-badge">{index === 0 ? 'Cover' : `Photo ${index + 1}`}</span><div className="admin-actions">{index > 0 && <button type="button" className="admin-button admin-button-secondary admin-button-small" onClick={() => void cover(photo.split('/').pop() || '')}>Make cover</button>}<button type="button" className="admin-button admin-button-danger admin-button-small" onClick={() => void removePhoto(photo.split('/').pop() || '')}><Trash2 size={13} /> Remove</button></div></div>)}{editing.photos.length < 6 && <label className="gallery-photo-add"><ImagePlus size={22} />{busyPhoto ? <><LoaderCircle className="admin-spin" size={16} /> Uploading...</> : <><Upload size={16} /> Add photos<input ref={inputRef} hidden type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={!!busyPhoto} onChange={(event) => void upload(event)} /></>}</label>}</div></fieldset>}
      {!editing && <div className="admin-notice">Save the card before uploading photos.</div>}
      <div className="admin-form-actions"><button type="button" className="admin-button admin-button-secondary" onClick={() => setEditing(undefined)}><X size={15} /> Cancel</button><button className="admin-button" disabled={saving}><Save size={15} /> {saving ? 'Saving...' : editing ? 'Save changes' : 'Create card'}</button></div>
    </form>
  </section>

  return <section className="admin-page">
    <div className="admin-page-heading"><div><span className="admin-eyebrow">MEDIA / GALLERY</span><h2>Gallery</h2></div><button className="admin-button" onClick={openCreate}><Plus size={16} /> Add card</button></div>
    {error && <div className="admin-alert admin-alert-error">{error}</div>}
    <div className="admin-tabs">{programs.map((item) => <button key={item.id} className={program === item.id ? 'is-active' : ''} onClick={() => { setProgram(item.id); setError('') }}>{item.label}</button>)}</div>
    {loading ? <div className="admin-state"><LoaderCircle className="admin-spin" size={22} /> Loading gallery...</div> : visibleItems.length === 0 ? <div className="admin-empty"><h3>No cards in {label}.</h3><p>Add the first documented moment for this program.</p></div> : <div className="gallery-list">{visibleItems.map((item) => <article className="gallery-list-card" key={item.id}><div className="gallery-list-thumb">{item.photos[0] ? <img src={resolveImageUrl(item.photos[0])} alt="" /> : <ImagePlus size={22} />}</div><div className="gallery-list-content"><div><strong>{String(item.number).padStart(2, '0')}</strong><h3>{item.title}</h3><p>{item.description}</p></div><small>{item.year || 'No year'} · {item.photos.length}/6 photos</small></div>{!item.published && <span className="admin-status admin-status-unpublished">Hidden</span>}<div className="admin-actions"><button className="admin-button admin-button-small" onClick={() => openEdit(item)}><Pencil size={13} /> Edit</button><button className="admin-button admin-button-secondary admin-button-small" onClick={() => void toggle(item)}>{item.published ? 'Hide' : 'Show'}</button><button className="admin-button admin-button-danger admin-button-small" onClick={() => void remove(item)}><Trash2 size={13} /> Delete</button></div></article>)}</div>}
  </section>
}

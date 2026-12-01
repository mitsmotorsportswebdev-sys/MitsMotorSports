// Covers database-backed project, team/alumni, ordering, and image routes/seeding.
// Run with npm run test:integration and EVENTS_TEST_MONGODB_URI pointing to a dedicated database ending in _test.
// The _test suffix is enforced; never point this test at the real database.
import assert from 'node:assert/strict'
import test from 'node:test'
import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import { Group, Image, Member, Project } from '../models/team-model.js'
import { mountTeamRoutes } from '../routes/team-routes.js'
import { resetTeamPage, seedTeamPage } from '../scripts/seed-team-page.js'

const uri = process.env.EVENTS_TEST_MONGODB_URI
if (!uri) throw new Error('EVENTS_TEST_MONGODB_URI is required; refusing to run integration tests')
if (!new URL(uri).pathname.replace(/^\/+/, '').endsWith('_test')) throw new Error('EVENTS_TEST_MONGODB_URI database name must end in _test')

const app = express()
app.use(express.json())
mountTeamRoutes(app, {
  ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image,
  authenticate: (request_, response, next) => (request_.headers.authorization ? next() : response.status(401).json({ success: false })),
})
const api = request(app)
const auth = { Authorization: 'Bearer integration-test' }
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0x02])
const bodyOf = (response) => JSON.stringify(response.body)
const status = (response, expected) => assert.equal(response.status, expected, bodyOf(response))
const value = (actual, expected, response) => assert.deepEqual(actual, expected, bodyOf(response))

// Connects to the explicitly configured test database.
test.before(async () => mongoose.connect(uri))
// Clears project/team records and only their referenced images before each case.
test.beforeEach(async () => {
  const [projects, members] = await Promise.all([
    Project.find({}, { heroImage: 1 }),
    Member.find({}, { image: 1 }),
  ])
  const imageIds = [...projects.map((project_) => project_.heroImage), ...members.map((member_) => member_.image)].filter(Boolean)
  await Promise.all([
    Project.deleteMany({}),
    Group.deleteMany({}),
    Member.deleteMany({}),
    imageIds.length ? Image.deleteMany({ _id: { $in: imageIds } }) : Promise.resolve(),
  ])
})
// Closes the database connection after this file's tests.
test.after(async () => mongoose.disconnect())

// Creates a project with the required copy fields.
async function project(slug = `project-${Math.random().toString(16).slice(2)}`) {
  return Project.create({ slug, title: slug, tagline: 'Tag', overview: 'Overview', stats: [], specs: [] })
}
// Creates an ordered group attached to a project.
async function group(project_, name, order = 0) {
  return Group.create({ project: project_._id, name, order })
}
// Creates an ordered member, optionally hidden from public project reads.
async function member(group_, name, order, visible = true) {
  return Member.create({ group: group_._id, name, role: 'Role', order, visible })
}
// Builds an authenticated request under the admin API prefix.
function admin(path, method = 'get') {
  return api[method](`/api/admin${path}`).set(auth)
}
// Sends an authenticated raw image upload to a route.
async function upload(path, data = jpeg, contentType = 'image/jpeg') {
  return api.put(path).set({ ...auth, 'Content-Type': contentType }).send(data)
}

test('public project hides members and unknown slugs are 404', async () => {
  const project_ = await project('aethon')
  const group_ = await group(project_, 'Crew')
  await member(group_, 'Visible', 0)
  await member(group_, 'Hidden', 1, false)
  const response = await api.get('/api/projects/aethon')
  status(response, 200)
  value(response.body.data.memberCount, 1, response)
  value(response.body.data.groups[0].members.length, 1, response)
  const unknown = await api.get('/api/projects/nope')
  status(unknown, 404)
})

test('team project is readable but hidden from project lists', async () => {
  const team = await project('team')
  const section = await group(team, 'Faculty In Charge')
  await member(section, 'Advisor', 1)
  await project('aethon')
  await project('ebaja')
  let response = await api.get('/api/projects/team')
  status(response, 200)
  value(response.body.data.groups[0].name, 'Faculty In Charge', response)
  response = await api.get('/api/projects')
  status(response, 200)
  value(response.body.data.map((item) => item.slug), ['aethon', 'ebaja'], response)
  response = await admin('/projects')
  status(response, 200)
  value(response.body.data.map((item) => item.slug), ['aethon', 'ebaja'], response)
})

test('alumni project is readable but hidden from project lists', async () => {
  const alumni = await project('alumni')
  const newest = await group(alumni, '2025', 0)
  const older = await group(alumni, '2024', 1)
  const first = await Member.create({ group: newest._id, name: 'First alumnus', order: 0 })
  await Member.create({ group: newest._id, name: 'Second alumnus', order: 1 })
  await Member.create({ group: older._id, name: 'Older alumnus', order: 0 })
  await project('aethon')
  await project('ebaja')
  let response = await api.get('/api/projects/alumni')
  status(response, 200)
  value(response.body.data.groups.map((item) => item.name), ['2025', '2024'], response)
  value(response.body.data.groups[0].members.map((item) => item.name), ['First alumnus', 'Second alumnus'], response)
  value(response.body.data.groups[0].members[0].role, undefined, response)
  response = await api.get('/api/projects')
  status(response, 200)
  value(response.body.data.map((item) => item.slug), ['aethon', 'ebaja'], response)
  response = await admin('/projects')
  status(response, 200)
  value(response.body.data.map((item) => item.slug), ['aethon', 'ebaja'], response)
  value(await Member.findById(first._id).then((item) => item.order), 0, response)
})

test('alumni admin members support optional roles, ordering, and photos', async () => {
  const alumni = await project('alumni')
  const first = await group(alumni, '2025', 0)
  const second = await group(alumni, '2024', 1)
  let response = await admin(`/projects/${alumni.slug}/groups`, 'post').send({ name: '2026' })
  status(response, 201)
  const createdGroup = await Group.findById(response.body.data.id)
  assert.equal(createdGroup.name, '2026')
  assert.equal(createdGroup.order, 2)
  response = await admin(`/groups/${first._id}/members`, 'post').send({ name: 'No role alumnus', role: '', visible: true })
  status(response, 201)
  const created = response.body.data
  response = await admin(`/groups/${first._id}/members`, 'post').send({ name: 'Second alumnus', role: 'Captain', visible: true })
  status(response, 201)
  const secondMember = response.body.data
  response = await admin(`/members/${created.id}/move`, 'post').send({ direction: 'down' })
  status(response, 200)
  value((await Member.find({ group: first._id }).sort({ order: 1 })).map((item) => item.name), ['Second alumnus', 'No role alumnus'], response)
  response = await admin(`/members/${created.id}`, 'patch').send({ name: 'Moved alumnus', role: '', groupId: second._id.toString() })
  status(response, 200)
  value((await Member.findById(created.id)).group.toString(), second._id.toString(), response)
  response = await upload(`/api/admin/members/${created.id}/photo`)
  status(response, 200)
  const imageId = String((await Member.findById(created.id)).image)
  value(response.body.data.imageUrl, `/api/images/${imageId}`, response)
  value(response.body.success, true, response)
  response = await upload(`/api/admin/members/${created.id}/photo`, Buffer.from([0xff, 0xd8, 0xff, 0x03]))
  status(response, 200)
  value(await Image.countDocuments({}), 1, response)
  response = await admin(`/members/${created.id}/photo`, 'delete')
  status(response, 200)
  value(await Image.countDocuments({}), 0, response)
  value(secondMember.role, 'Captain', response)
})

test('normal projects require copy fields while team does not', async () => {
  await assert.rejects(() => Project.create({ slug: 'aethon' }))
  const team = await Project.create({ slug: 'team' })
  assert.equal(team.slug, 'team')
})

// Confirms seeding replaces only the Team page and leaves Aethon/E-Baja intact.
test('team page seed has ordered sections, is idempotent, and resets independently', async () => {
  const aethon = await project('aethon')
  const ebaja = await project('ebaja')
  const seed = await seedTeamPage({ ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image })
  assert.deepEqual(seed.groups.map((section) => section.members.length), [2, 4, 3, 3, 4, 4])
  assert.deepEqual((await Group.find({ project: seed.project._id }).sort({ order: 1 })).map((section) => section.name), [
    'Faculty In Charge', 'Executive Committee', 'Program Council — Leads', 'Program Council — Subcom',
    'Program Council — Other/Leadership', 'Media Team',
  ])
  await seedTeamPage({ ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image })
  assert.equal(await Project.countDocuments({ slug: 'team' }), 1)
  assert.equal(await Group.countDocuments({ project: (await Project.findOne({ slug: 'team' }))._id }), 6)
  await resetTeamPage({ ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image })
  assert.equal(await Project.countDocuments({ _id: { $in: [aethon._id, ebaja._id] } }), 2)
  assert.equal(await Project.countDocuments({ slug: 'team' }), 0)
})

test('admin team project returns all seeded sections and members', async () => {
  await seedTeamPage({ ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image })
  const response = await admin('/projects/team')
  status(response, 200)
  value(response.body.data.groups.length, 6, response)
  value(response.body.data.groups.reduce((count, section) => count + section.members.length, 0), 20, response)
})

test('admin-created visible team member appears in the public project', async () => {
  const team = await project('team')
  const section = await group(team, 'Media Team')
  const created = await admin(`/groups/${section._id}/members`, 'post')
    .send({ name: 'New Team Member', role: 'Team Member', extras: 'Media Team', visible: true })
  status(created, 201)
  const response = await api.get('/api/projects/team')
  status(response, 200)
  assert.equal(response.body.data.groups.find((item) => item.name === 'Media Team').members.some((item) => item.name === 'New Team Member'), true)
})

test('team member and empty section deletion update the public project', async () => {
  const team = await project('team')
  const occupied = await group(team, 'Media Team')
  const empty = await group(team, 'Temporary', 1)
  const removable = await member(occupied, 'Removable', 0)
  let response = await admin(`/members/${removable._id}`, 'delete').send({ confirm: true })
  status(response, 200)
  response = await api.get('/api/projects/team')
  status(response, 200)
  assert.equal(response.body.data.groups.find((item) => item.name === 'Media Team').members.some((item) => item.name === 'Removable'), false)
  response = await admin(`/groups/${empty._id}`, 'delete').send({ confirm: true })
  status(response, 200)
  response = await api.get('/api/projects/team')
  status(response, 200)
  assert.equal(response.body.data.groups.some((item) => item.name === 'Temporary'), false)
})

test('team member edits and section renames update the public project', async () => {
  await seedTeamPage({ ProjectModel: Project, GroupModel: Group, MemberModel: Member, ImageModel: Image })
  const team = await Project.findOne({ slug: 'team' })
  const source = await Group.findOne({ project: team._id }).sort({ order: 1 })
  const target = await Group.findOne({ project: team._id }).sort({ order: -1 })
  const seeded = await Member.findOne({ group: source._id }).sort({ order: 1 })
  let response = await admin(`/members/${seeded._id}`, 'patch').send({
    name: 'Updated Team Member',
    role: 'Updated Role',
    groupId: target._id.toString(),
    visible: false,
  })
  status(response, 200)
  response = await admin(`/groups/${source._id}`, 'patch').send({ name: 'Renamed Faculty' })
  status(response, 200)
  response = await api.get('/api/projects/team')
  status(response, 200)
  assert.equal(response.body.data.groups.some((item) => item.name === 'Renamed Faculty'), true)
  assert.equal(response.body.data.groups.some((item) => item.members.some((item) => item.name === 'Updated Team Member')), false)
  const adminResponse = await admin('/projects/team')
  status(adminResponse, 200)
  const updated = adminResponse.body.data.groups.find((item) => item.name === target.name).members.find((item) => item.name === 'Updated Team Member')
  assert.equal(updated.role, 'Updated Role')
  assert.equal(updated.visible, false)
})

test('admin routes require login', async () => {
  const response = await api.get('/api/admin/projects')
  status(response, 401)
})

// Checks reorder operations swap adjacent records and leave boundary items in place.
test('members and groups move in order and stop at the ends', async () => {
  const project_ = await project()
  const first = await group(project_, 'First', 0)
  const second = await group(project_, 'Second', 1)
  const third = await group(project_, 'Third', 2)
  const one = await member(first, 'One', 0)
  const two = await member(first, 'Two', 1)
  const three = await member(first, 'Three', 2)
  let response = await admin(`/members/${two._id}/move`, 'post').send({ direction: 'down' })
  status(response, 200)
  value((await Member.find({ group: first._id }).sort({ order: 1 })).map((item) => item.name), ['One', 'Three', 'Two'], response)
  response = await admin(`/members/${two._id}/move`, 'post').send({ direction: 'up' })
  status(response, 200)
  value((await Member.find({ group: first._id }).sort({ order: 1 })).map((item) => item.name), ['One', 'Two', 'Three'], response)
  response = await admin(`/members/${one._id}/move`, 'post').send({ direction: 'up' })
  status(response, 200)
  value((await Member.find({ group: first._id }).sort({ order: 1 })).map((item) => item.name), ['One', 'Two', 'Three'], response)
  response = await admin(`/members/${three._id}/move`, 'post').send({ direction: 'down' })
  status(response, 200)
  value((await Member.find({ group: first._id }).sort({ order: 1 })).map((item) => item.name), ['One', 'Two', 'Three'], response)
  response = await admin(`/groups/${first._id}/move`, 'post').send({ direction: 'down' })
  status(response, 200)
  value((await Group.find({ project: project_._id }).sort({ order: 1 })).map((item) => item.name), ['Second', 'First', 'Third'], response)
  response = await admin(`/groups/${first._id}/move`, 'post').send({ direction: 'up' })
  status(response, 200)
  value((await Group.find({ project: project_._id }).sort({ order: 1 })).map((item) => item.name), ['First', 'Second', 'Third'], response)
  response = await admin(`/groups/${first._id}/move`, 'post').send({ direction: 'up' })
  status(response, 200)
  value((await Group.find({ project: project_._id }).sort({ order: 1 })).map((item) => item.name), ['First', 'Second', 'Third'], response)
  response = await admin(`/groups/${third._id}/move`, 'post').send({ direction: 'down' })
  status(response, 200)
  value((await Group.find({ project: project_._id }).sort({ order: 1 })).map((item) => item.name), ['First', 'Second', 'Third'], response)
})

// Confirms the API protects populated groups from deletion even with confirmation.
test('groups require confirmation and cannot delete non-empty sections', async () => {
  const project_ = await project()
  const occupied = await group(project_, 'Occupied')
  const empty = await group(project_, 'Empty', 1)
  await member(occupied, 'Member', 0)
  let response = await admin(`/groups/${occupied._id}`, 'delete').send({ confirm: true })
  status(response, 409)
  response = await admin(`/groups/${empty._id}`, 'delete').send({})
  status(response, 400)
  response = await admin(`/groups/${empty._id}`, 'delete').send({ confirm: true })
  status(response, 200)
  value(await Group.exists({ _id: empty._id }), null, response)
})

// Checks group transfers append in order and reject a destination in another project.
test('member moves only within its project and appends to the target group', async () => {
  const firstProject = await project()
  const secondProject = await project()
  const source = await group(firstProject, 'Source')
  const target = await group(firstProject, 'Target', 1)
  const other = await group(secondProject, 'Other')
  await member(target, 'Existing', 0)
  const moving = await member(source, 'Moving', 0)
  let response = await admin(`/members/${moving._id}`, 'patch').send({ name: 'Moving', role: 'Role', groupId: String(target._id) })
  status(response, 200)
  value((await Member.findById(moving._id)).order, 1, response)
  value(String((await Member.findById(moving._id)).group), String(target._id), response)
  response = await admin(`/members/${moving._id}`, 'patch').send({ name: 'Moving', role: 'Role', groupId: String(other._id) })
  status(response, 409)
})

test('public project preserves order, visibility, and image URLs', async () => {
  const project_ = await project('aethon')
  const first = await group(project_, 'First', 0)
  const second = await group(project_, 'Second', 1)
  const visible = await member(first, 'Visible', 0)
  await member(first, 'Hidden', 1, false)
  await member(second, 'Second member', 0)
  let response = await api.get('/api/projects/aethon')
  status(response, 200)
  value(response.body.data.groups.map((item) => item.name), ['First', 'Second'], response)
  value(response.body.data.groups[0].members.map((item) => item.name), ['Visible'], response)
  value(response.body.data.memberCount, 2, response)
  value(response.body.data.groups[0].members[0].imageUrl, null, response)
  const photo = await upload(`/api/admin/members/${visible._id}/photo`)
  status(photo, 200)
  const imageId = String((await Member.findById(visible._id)).image)
  response = await api.get('/api/projects/aethon')
  status(response, 200)
  value(response.body.data.groups[0].members[0].imageUrl, `/api/images/${imageId}`, response)
})

// Verifies content checks, serving headers, and removal of replaced/deleted image records.
test('photos validate bytes, expose headers, replace, and delete images', async () => {
  const project_ = await project()
  const group_ = await group(project_, 'Crew')
  const member_ = await member(group_, 'Member', 0)
  let response = await upload(`/api/admin/members/${member_._id}/photo`)
  status(response, 200)
  const first = await Member.findById(member_._id)
  const firstId = String(first.image)
  response = await api.get(`/api/images/${firstId}`)
  status(response, 200)
  value(response.headers['content-type'], 'image/jpeg', response)
  value(response.headers['x-content-type-options'], 'nosniff', response)
  value(response.headers['cache-control'], 'public, max-age=31536000, immutable', response)
  value(Buffer.from(response.body), jpeg, response)
  response = await upload(`/api/admin/members/${member_._id}/photo`, Buffer.from([0xff, 0xd8, 0xff, 0x03]))
  status(response, 200)
  value(await Image.countDocuments({}), 1, response)
  value(await Image.exists({ _id: firstId }), null, response)
  response = await admin(`/members/${member_._id}/photo`, 'delete')
  status(response, 200)
  value(await Image.countDocuments({}), 0, response)
  response = await upload(`/api/admin/members/${member_._id}/photo`, Buffer.from('<svg></svg>'), 'image/svg+xml')
  status(response, 415)
  response = await upload(`/api/admin/members/${member_._id}/photo`, Buffer.from('<svg></svg>'), 'image/jpeg')
  status(response, 415)
  response = await upload(`/api/admin/members/${member_._id}/photo`, Buffer.alloc(400 * 1024 + 1), 'image/jpeg')
  status(response, 413)
  response = await api.get('/api/images/not-an-id')
  status(response, 404)
  response = await api.get(`/api/images/${new mongoose.Types.ObjectId()}`)
  status(response, 404)
})

test('deleting a member requires confirmation and deletes its photo', async () => {
  const project_ = await project()
  const group_ = await group(project_, 'Crew')
  const member_ = await member(group_, 'Member', 0)
  let response = await upload(`/api/admin/members/${member_._id}/photo`)
  status(response, 200)
  response = await admin(`/members/${member_._id}`, 'delete').send({})
  status(response, 400)
  response = await admin(`/members/${member_._id}`, 'delete').send({ confirm: true })
  status(response, 200)
  value(await Member.exists({ _id: member_._id }), null, response)
  value(await Image.countDocuments({}), 0, response)
})

test('hero photo uploads, replaces, and deletes', async () => {
  const project_ = await project('aethon')
  let response = await upload('/api/admin/projects/aethon/hero')
  status(response, 200)
  const first = await Project.findById(project_._id)
  const firstId = String(first.heroImage)
  response = await upload('/api/admin/projects/aethon/hero', Buffer.from([0xff, 0xd8, 0xff, 0x04]))
  status(response, 200)
  value(await Image.countDocuments({}), 1, response)
  value(await Image.exists({ _id: firstId }), null, response)
  response = await admin('/projects/aethon/hero', 'delete')
  status(response, 200)
  value((await Project.findById(project_._id)).heroImage, null, response)
  value(await Image.countDocuments({}), 0, response)
})

test('project patch validates editable text, stats, unknown fields, and links', async () => {
  await project('aethon')
  let response = await admin('/projects/aethon', 'patch').send({ title: ' Aethon Updated ' })
  status(response, 200)
  value(response.body.data.title, 'Aethon Updated', response)
  response = await admin('/projects/aethon', 'patch').send({ stats: Array.from({ length: 5 }, (_, index) => ({ label: `S${index}`, value: 'V' })) })
  status(response, 400)
  response = await admin('/projects/aethon', 'patch').send({ unknown: 'field' })
  status(response, 400)
  response = await admin('/projects/aethon', 'patch').send({ primaryCtaHref: 'javascript:alert(1)' })
  if (response.status === 200) assert.fail(`BUG: javascript button link accepted: ${bodyOf(response)}`)
  status(response, 400)
})

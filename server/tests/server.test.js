// Covers admin login, sessions, password changes, rate limiting, and setup.
// Unit tests run with npm test.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import express from 'express'
import test from 'node:test'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { createApp, errorHandler } from '../app.js'
import { loadConfig } from '../config.js'
import { resetAdminPassword, setupAdmin } from '../utils/provision.js'

const config = {
  jwtSecret: 'a-secret-that-is-longer-than-thirty-two-characters',
  jwtExpiresIn: '8h',
  clientUrl: 'http://localhost:5173',
  adminEmail: 'mitsmotorsportswebdev@gmail.com',
  trustProxy: 0,
  passwordChangeIpWindowMs: 900_000,
  passwordChangeIpLimit: 5,
  passwordChangeAccountWindowMs: 900_000,
  passwordChangeAccountLimit: 5,
}

// Builds an ephemeral HTTP server with an in-memory admin fixture for each test.
async function createFixture() {
  return createConfiguredFixture()
}

async function createConfiguredFixture({ tokenVersion = 0, configOverrides = {} } = {}) {
  const fixtureConfig = { ...config, ...configOverrides }
  const admin = {
    _id: 'admin-id',
    email: fixtureConfig.adminEmail,
    role: 'admin',
    passwordHash: await bcrypt.hash('correct-password', 12),
    passwordChangedAt: new Date(),
    tokenVersion,
  }
  const Admin = {
    findOne: async () => admin,
    findById: async () => ({ ...admin }),
    findOneAndUpdate: async (_query, update) => {
      if (update.$set) Object.assign(admin, update.$set)
      if (update.$inc?.tokenVersion) admin.tokenVersion = (admin.tokenVersion ?? 0) + update.$inc.tokenVersion
      return admin
    },
  }
  const app = createApp({ Admin, config: fixtureConfig })
  const server = http.createServer(app)
  server.listen(0)
  await once(server, 'listening')
  return { admin, Admin, app, server, url: `http://127.0.0.1:${server.address().port}` }
}

function signAdminToken(admin, claims = {}) {
  return jwt.sign({
    sub: admin._id,
    role: 'admin',
    passwordChangedAt: admin.passwordChangedAt.getTime(),
    tokenVersion: admin.tokenVersion ?? 0,
    ...claims,
  }, config.jwtSecret, { expiresIn: '8h' })
}

// Builds a small app that shares the production error handler for request-error tests.
async function createErrorFixture() {
  const app = express()
  app.use(express.json({ limit: '20kb' }))
  app.get('/test-error', () => { throw new Error('test-only internal detail') })
  app.use(errorHandler)
  const server = http.createServer(app)
  server.listen(0)
  await once(server, 'listening')
  return { server, url: `http://127.0.0.1:${server.address().port}` }
}

// Sends a JSON POST to the fixture server.
async function post(url, path, body, headers = {}) {
  return fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

test('successful login trims and normalizes the allowed email', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const response = await post(fixture.url, '/api/admin/login', { email: ` ${config.adminEmail.toUpperCase()} `, password: 'correct-password' })
  const payload = await response.json()
  assert.equal(response.status, 200)
  assert.equal(payload.data.user.role, 'admin')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.ok(payload.data.token)
  assert.equal(jwt.verify(payload.data.token, config.jwtSecret).tokenVersion, 0)
})

// Checks account lookup differences do not change the public authentication error.
test('wrong password, unknown email, and another email use the same generic response', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const responses = await Promise.all([
    post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'wrong-password' }),
    post(fixture.url, '/api/admin/login', { email: 'unknown@example.com', password: 'wrong-password' }),
    post(fixture.url, '/api/admin/login', { email: 'other@example.com', password: 'wrong-password' }),
  ])
  const payloads = await Promise.all(responses.map((response) => response.json()))
  assert.deepEqual(payloads.map((payload) => payload.message), ['Invalid email or password.', 'Invalid email or password.', 'Invalid email or password.'])
})

test('login rate limiting returns a clear error', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const responses = []
  for (let attempt = 0; attempt < 6; attempt += 1) responses.push(await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'wrong-password' }))
  assert.equal(responses.at(-1).status, 429)
  assert.match((await responses.at(-1).json()).message, /Too many login attempts/)
})

test('malformed JSON returns a generic bad-request response', async (t) => {
  const fixture = await createErrorFixture()
  t.after(() => fixture.server.close())
  const response = await fetch(`${fixture.url}/test-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{invalid',
  })
  assert.equal(response.status, 400)
  assert.deepEqual(await response.json(), { success: false, message: 'Invalid request body' })
})

test('oversized JSON returns a generic payload-too-large response', async (t) => {
  const fixture = await createErrorFixture()
  t.after(() => fixture.server.close())
  const response = await fetch(`${fixture.url}/test-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: 'x'.repeat(20 * 1024) }),
  })
  assert.equal(response.status, 413)
  assert.deepEqual(await response.json(), { success: false, message: 'Request too large' })
})

test('unexpected errors return a generic internal-server response', async (t) => {
  const fixture = await createErrorFixture()
  t.after(() => fixture.server.close())
  const response = await fetch(`${fixture.url}/test-error`)
  const body = await response.text()
  assert.equal(response.status, 500)
  assert.deepEqual(JSON.parse(body), { success: false, message: 'Internal server error' })
  assert.doesNotMatch(body, /stack|test-only internal detail/)
})

test('invalid and expired tokens are rejected without database changes', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const expired = jwt.sign({ sub: fixture.admin._id, role: 'admin', passwordChangedAt: fixture.admin.passwordChangedAt.getTime() }, config.jwtSecret, { expiresIn: -1 })
  const response = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${expired}` } })
  assert.equal(response.status, 401)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const invalid = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: 'Bearer not-a-token' } })
  assert.equal(invalid.status, 401)
})

test('all admin API routes reject missing, expired, old-version, and versionless tokens', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const routes = fixture.app.router.stack.flatMap(({ route }) => {
    if (!route || typeof route.path !== 'string' || !route.path.startsWith('/api/admin/')) return []
    if (route.path === '/api/admin/login') return []
    return Object.entries(route.methods)
      .filter(([, enabled]) => enabled)
      .map(([method]) => [
        method.toUpperCase(),
        route.path.replace(/:id|:photoId/g, '000000000000000000000001').replace(':slug', 'aethon').replace(':slot', '0'),
      ])
  })
  assert.ok(routes.length > 0, 'admin API routes should be discovered from the mounted Express router')
  const expiredToken = jwt.sign({
    sub: fixture.admin._id,
    role: 'admin',
    passwordChangedAt: fixture.admin.passwordChangedAt.getTime(),
    tokenVersion: 0,
    exp: Math.floor(Date.now() / 1000) - 1,
  }, config.jwtSecret)
  const oldVersionToken = signAdminToken(fixture.admin, { tokenVersion: 1 })
  const versionlessToken = jwt.sign({
    sub: fixture.admin._id,
    role: 'admin',
    passwordChangedAt: fixture.admin.passwordChangedAt.getTime(),
  }, config.jwtSecret, { expiresIn: '8h' })
  const tokens = [null, expiredToken, oldVersionToken, versionlessToken]

  for (const [method, path] of routes) {
    for (const token of tokens) {
      const headers = token ? { Authorization: `Bearer ${token}` } : {}
      const response = await fetch(`${fixture.url}${path}`, { method, headers })
      assert.equal(response.status, 401, `${method} ${path} should reject ${token ? 'an invalid token' : 'no token'}`)
    }
  }
})

test('password change invalidates earlier tokens and enforces password rules', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const login = await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'correct-password' })
  const token = (await login.json()).data.token
  const response = await post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword: 'new-password-1234' }, { Authorization: `Bearer ${token}` })
  assert.equal(response.status, 200)
  assert.equal(fixture.admin.tokenVersion, 1)
  const oldTokenResponse = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(oldTokenResponse.status, 401)
})

// Fixes the clock within one second to check timestamp invalidation remains monotonic.
test('a token issued in the same second as a password change is rejected', async (t) => {
  const fixture = await createFixture()
  // Closes the per-test HTTP server after assertions finish.
  t.after(() => fixture.server.close())
  const originalTime = Date.now
  const sameSecond = fixture.admin.passwordChangedAt.getTime() + 500
  Date.now = () => sameSecond
  try {
    const token = signAdminToken(fixture.admin)
    const response = await post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword: 'new-password-4567' }, { Authorization: `Bearer ${token}` })
    assert.equal(response.status, 200)
    const oldTokenResponse = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(oldTokenResponse.status, 401)
  } finally {
    Date.now = originalTime
  }
})

test('logout revokes the current and second-device tokens', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const firstLogin = await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'correct-password' })
  const secondLogin = await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'correct-password' })
  const firstToken = (await firstLogin.json()).data.token
  const secondToken = (await secondLogin.json()).data.token
  const logout = await post(fixture.url, '/api/admin/logout', {}, { Authorization: `Bearer ${firstToken}` })
  assert.equal(logout.status, 200)
  assert.equal(fixture.admin.tokenVersion, 1)
  for (const token of [firstToken, secondToken]) {
    const response = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${token}` } })
    assert.equal(response.status, 401)
  }
})

test('simultaneous logouts both succeed and atomically increment tokenVersion', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const originalFindById = fixture.Admin.findById
  let lookups = 0
  let releaseLookups
  const bothLookups = new Promise((resolve) => { releaseLookups = resolve })
  fixture.Admin.findById = async (id) => {
    const snapshot = await originalFindById(id)
    lookups += 1
    if (lookups === 2) releaseLookups()
    await bothLookups
    return snapshot
  }
  const token = signAdminToken(fixture.admin)
  const headers = { Authorization: `Bearer ${token}` }
  const responses = await Promise.all([
    post(fixture.url, '/api/admin/logout', {}, headers),
    post(fixture.url, '/api/admin/logout', {}, headers),
  ])
  assert.deepEqual(responses.map((response) => response.status), [200, 200])
  assert.equal(fixture.admin.tokenVersion, 2)
})

test('an admin missing tokenVersion in the database can log in with version zero', async (t) => {
  const fixture = await createConfiguredFixture({ tokenVersion: undefined })
  t.after(() => fixture.server.close())
  const login = await post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'correct-password' })
  assert.equal(login.status, 200)
  const token = (await login.json()).data.token
  assert.equal(jwt.verify(token, config.jwtSecret).tokenVersion, 0)
  const session = await fetch(`${fixture.url}/api/admin/session`, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(session.status, 200)
})

test('new passwords enforce the 12-character and 72-byte rules before bcrypt', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const token = signAdminToken(fixture.admin)
  const originalCompare = bcrypt.compare
  let compareCalls = 0
  bcrypt.compare = async (...args) => { compareCalls += 1; return originalCompare(...args) }
  try {
    const passwords = ['a'.repeat(11), 'a'.repeat(73), 'é'.repeat(37)]
    for (const newPassword of passwords) {
      const response = await post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword }, { Authorization: `Bearer ${token}` })
      assert.equal(response.status, 400)
      assert.equal((await response.json()).message, 'New password must be at least 12 characters and no more than 72 UTF-8 bytes.')
    }
    assert.equal(compareCalls, 0)
  } finally {
    bcrypt.compare = originalCompare
  }
})

test('login rejects non-string and over-72-byte passwords before bcrypt with one generic message', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const originalCompare = bcrypt.compare
  let compareCalls = 0
  bcrypt.compare = async (...args) => { compareCalls += 1; return originalCompare(...args) }
  try {
    const responses = await Promise.all([
      post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 42 }),
      post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'a'.repeat(73) }),
      post(fixture.url, '/api/admin/login', { email: config.adminEmail, password: 'é'.repeat(37) }),
    ])
    assert.deepEqual(responses.map((response) => response.status), [401, 401, 401])
    const messages = await Promise.all(responses.map(async (response) => (await response.json()).message))
    assert.deepEqual(messages, Array(3).fill('Invalid email or password.'))
    assert.equal(compareCalls, 0)
  } finally {
    bcrypt.compare = originalCompare
  }
})

test('auth request bodies over 2 KB return 413 before bcrypt', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const originalCompare = bcrypt.compare
  let compareCalls = 0
  bcrypt.compare = async (...args) => { compareCalls += 1; return originalCompare(...args) }
  try {
    const oversizedBody = { value: 'x'.repeat(3_000) }
    const login = await post(fixture.url, '/api/admin/login', oversizedBody)
    const change = await post(fixture.url, '/api/admin/password', oversizedBody, {
      Authorization: `Bearer ${signAdminToken(fixture.admin)}`,
    })
    assert.equal(login.status, 413)
    assert.equal(change.status, 413)
    assert.equal(compareCalls, 0)
  } finally {
    bcrypt.compare = originalCompare
  }
})

test('password change rate limits return 429 by IP and by admin account', async (t) => {
  const ipFixture = await createConfiguredFixture({ configOverrides: { passwordChangeIpLimit: 1 } })
  t.after(() => ipFixture.server.close())
  const token = signAdminToken(ipFixture.admin)
  const headers = { Authorization: `Bearer ${token}` }
  await post(ipFixture.url, '/api/admin/password', { currentPassword: 'wrong', newPassword: 'short' }, headers)
  const ipLimited = await post(ipFixture.url, '/api/admin/password', { currentPassword: 'wrong', newPassword: 'short' }, headers)
  assert.equal(ipLimited.status, 429)

  const accountFixture = await createConfiguredFixture({ configOverrides: { passwordChangeAccountLimit: 1 } })
  t.after(() => accountFixture.server.close())
  const accountToken = signAdminToken(accountFixture.admin)
  const accountHeaders = { Authorization: `Bearer ${accountToken}` }
  await post(accountFixture.url, '/api/admin/password', { currentPassword: 'wrong', newPassword: 'valid-password-123' }, accountHeaders)
  const accountLimited = await post(accountFixture.url, '/api/admin/password', { currentPassword: 'wrong', newPassword: 'valid-password-123' }, accountHeaders)
  assert.equal(accountLimited.status, 429)
})

test('concurrent password changes return 429 while bcrypt is busy', async (t) => {
  const fixture = await createFixture()
  t.after(() => fixture.server.close())
  const originalCompare = bcrypt.compare
  let signalStarted
  let releaseCompare
  const started = new Promise((resolve) => { signalStarted = resolve })
  const gate = new Promise((resolve) => { releaseCompare = resolve })
  bcrypt.compare = async (password, hash) => {
    if (password === 'correct-password') {
      signalStarted()
      await gate
      return originalCompare(password, hash)
    }
    return false
  }
  const headers = { Authorization: `Bearer ${signAdminToken(fixture.admin)}` }
  try {
    const firstChange = post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword: 'new-password-1234' }, headers)
    await started
    const secondChange = await post(fixture.url, '/api/admin/password', { currentPassword: 'correct-password', newPassword: 'new-password-5678' }, headers)
    assert.equal(secondChange.status, 429)
    releaseCompare()
    assert.equal((await firstChange).status, 200)
  } finally {
    releaseCompare()
    bcrypt.compare = originalCompare
  }
})

test('SESSION_HOURS sets the fixed JWT lifetime and rate-limit configuration defaults', () => {
  const base = {
    MONGODB_URI: 'mongodb://localhost/test',
    JWT_SECRET: config.jwtSecret,
    CLIENT_URL: config.clientUrl,
    ADMIN_EMAIL: config.adminEmail,
  }
  const defaults = loadConfig(base)
  assert.equal(defaults.jwtExpiresIn, '8h')
  assert.equal(defaults.passwordChangeIpWindowMs, 900_000)
  assert.equal(defaults.passwordChangeIpLimit, 5)
  assert.equal(defaults.passwordChangeAccountWindowMs, 900_000)
  assert.equal(defaults.passwordChangeAccountLimit, 5)
  assert.equal(loadConfig({ ...base, SESSION_HOURS: '12' }).jwtExpiresIn, '12h')
})

test('setup refuses to create a second admin', async () => {
  const records = []
  const Admin = {
    countDocuments: async () => records.length,
    create: async (record) => { records.push(record); return record },
  }
  await setupAdmin({ Admin, config, password: 'first-password-123' })
  await assert.rejects(() => setupAdmin({ Admin, config, password: 'second-password-123' }), /already exists/)
  assert.equal(records.length, 1)
})

test('admin setup and reset reject passwords outside the same length and byte limits', async () => {
  const records = []
  const Admin = {
    countDocuments: async () => records.length,
    create: async (record) => { records.push(record); return record },
    findOne: async () => records[0],
  }
  for (const password of ['a'.repeat(11), 'a'.repeat(73), 'é'.repeat(37)]) {
    await assert.rejects(() => setupAdmin({ Admin, config, password }), /12 characters.*72 UTF-8 bytes/)
    await assert.rejects(() => resetAdminPassword({ Admin, config, password }), /12 characters.*72 UTF-8 bytes/)
  }
})

# MITS Motorsports Club

The MITS Motorsports Club website has a React/Vite frontend, a Node/Express
backend backed by MongoDB, and an admin panel.

## Requirements and setup

Install Node.js and MongoDB. Install dependencies, copy `.env.example` to `.env`,
then fill in the required values:

```powershell
npm install
Copy-Item .env.example .env
```

Backend environment variables:

- Set `NODE_ENV=production` on the host.
- `MONGODB_URI` — MongoDB connection string, including the database name.
- `JWT_SECRET` — secret for signing admin tokens; at least 32 characters.
- `CLIENT_URL` — allowed frontend origin.
- `ADMIN_EMAIL` — email address for the configured admin.
- `PORT` — server port; defaults to `5000`.
- `SESSION_HOURS` — fixed admin token lifetime in hours; defaults to `8`; tokens do not refresh.
- `TRUST_PROXY` — number of trusted proxy hops; defaults to `0`.
- `ADMIN_PASSWORD_IP_RATE_LIMIT_WINDOW_MS` / `ADMIN_PASSWORD_IP_RATE_LIMIT_MAX` —
  password-change limit per IP; defaults to `900000` ms and `5` attempts.
- `ADMIN_PASSWORD_ACCOUNT_RATE_LIMIT_WINDOW_MS` / `ADMIN_PASSWORD_ACCOUNT_RATE_LIMIT_MAX` —
  password-change limit per admin account; defaults to `900000` ms and `5` attempts.
- `EVENTS_RATE_LIMIT_WINDOW_MS` — event registration rate-limit window; defaults to `600000`.
- `EVENTS_RATE_LIMIT_MAX` — event registrations per window; defaults to `10`.
- `TEAM_RATE_LIMIT_WINDOW_MS` — public team/project rate-limit window; defaults to `900000`.
- `TEAM_RATE_LIMIT_MAX` — public team/project requests per window; defaults to `300`.
- `REGISTRATION_RETENTION_DAYS` — event registration retention period; defaults to `90`.

## Running

- `npm run dev` — start the Vite frontend.
- `npm run server` — start the Express server.
- `npm run build` — type-check and create the production frontend build.
- `npm run preview` — preview the production build.

Run the frontend and backend in separate terminals. The server requires its
MongoDB connection and backend environment values.

## Folder map

- `server/` — `index.js` starts the service; `app.js` creates the Express app;
  `config.js` loads backend configuration.
- `server/models/` — Mongoose models.
- `server/routes/` — Express API route modules.
- `server/utils/` — shared validation, password, and provisioning helpers.
- `server/scripts/` — admin, reset, seed, and expiry command-line scripts.
- `server/tests/` — Node unit tests and database-backed integration tests.
- `src/admin/` — admin panel pages, components, services, and styles.
- `src/components/` — shared public-site components.
- `src/data/` — static site and seed input data.
- `src/layouts/` — page layouts.
- `src/pages/` — public pages.
- `src/services/` — frontend API/data services.
- `src/styles/` — global styles.

## npm scripts

- `dev` — start the Vite development server.
- `build` — run TypeScript project checks and build with Vite.
- `preview` — preview the production build.
- `test` — run the Node test runner's discovered unit tests.
- `server` — start `server/index.js`.
- `setup-admin` — create the configured admin account.
- `reset-admin-password` — replace the configured admin password.
- `reset-events` — reset event data.
- `reset-team` — reset team/project data.
- `seed-team` — seed project/team data from static project data.
- `reset-team-page` — reset team page data.
- `seed-team-page` — seed team page data.
- `reset-alumni` — reset alumni page data.
- `seed-alumni` — seed alumni data.
- `seed-legacy` — seed legacy data.
- `reset-legacy` — reset legacy data.
- `seed-gallery` — seed gallery data.
- `reset-gallery` — reset gallery data.
- `reconcile-seats` — recompute reserved seat counters from registrations; safe to rerun when no registration writes are in flight.
- `refresh-expiry` — refresh event registration expiry dates.
- `test:events:integration` — run the Events integration test.
- `test:integration` — run Events, Team, Legacy, and Gallery integration tests.

## Tests

Run `npm test` for unit tests. Run `npm run test:integration` for the
database-backed integration tests. Set `EVENTS_TEST_MONGODB_URI` in `.env` to a
separate test database; its database name must end in `_test`.

## API overview

Admin endpoints require authentication.

### Admin authentication (`server/app.js`)

- Public: `POST /api/admin/login` — verify credentials and issue a fixed-lifetime JWT.
- Admin: `GET /api/admin/session` — validate the current session.
- Admin: `POST /api/admin/logout` — revoke all admin sessions on every device.
- Admin: `POST /api/admin/password` — change the password and revoke all sessions.

Tokens are stored in the browser tab's `sessionStorage`; there is no refresh flow.
Logout and password changes increment the admin's token version, invalidating every
previously issued token. New passwords require at least 12 characters and no more
than 72 UTF-8 bytes.

### Events (`server/routes/event-routes.js`)

- Public: `GET /api/events` — list events.
- Public: `GET /api/events/:id` — get an event.
- Public: `POST /api/events/:id/registrations` — register for an event.
- Admin: `GET /api/admin/events` — list events.
- Admin: `GET /api/admin/events/:id` — get an event.
- Admin: `POST /api/admin/events` — create an event.
- Admin: `PATCH /api/admin/events/:id` — update an event.
- Admin: `DELETE /api/admin/events/:id` — delete an event.
- Admin: `PATCH /api/admin/events/:id/registration` — open or close registration.
- Admin: `GET /api/admin/events/:id/registrations` — list registrations.
- Admin: `PATCH /api/admin/registrations/:id` — update a registration.
- Admin: `POST /api/admin/registrations/:id/approve` — approve a registration.
- Admin: `POST /api/admin/events/:id/approve-all` — approve pending registrations.
- Admin: `DELETE /api/admin/registrations/:id` — delete a registration.
- Admin: `GET /api/admin/events/:id/export` — export registrations.

### Team and projects (`server/routes/team-routes.js`)

- Public: `GET /api/projects` — list projects.
- Public: `GET /api/projects/:slug` — get a project and its visible team.
- Public: `GET /api/images/:id` — retrieve an image.
- Admin: `GET /api/admin/projects` — list projects.
- Admin: `GET /api/admin/projects/:slug` — get a project.
- Admin: `PATCH /api/admin/projects/:slug` — update project text and sections.
- Admin: `PUT /api/admin/projects/:slug/hero` — upload a project hero image.
- Admin: `DELETE /api/admin/projects/:slug/hero` — remove a project hero image.
- Admin: `POST /api/admin/projects/:slug/groups` — create a project group.
- Admin: `PATCH /api/admin/groups/:id` — update a group.
- Admin: `POST /api/admin/groups/:id/move` — move a group.
- Admin: `DELETE /api/admin/groups/:id` — delete a group.
- Admin: `POST /api/admin/groups/:id/members` — create a member.
- Admin: `PATCH /api/admin/members/:id` — update a member.
- Admin: `POST /api/admin/members/:id/move` — move a member.
- Admin: `DELETE /api/admin/members/:id` — delete a member.
- Admin: `PUT /api/admin/members/:id/photo` — upload a member photo.
- Admin: `DELETE /api/admin/members/:id/photo` — remove a member photo.

### Legacy (`server/routes/legacy-routes.js`)

- Public: `GET /api/legacy` — list visible legacy entries.
- Admin: `GET /api/admin/legacy` — list legacy entries.
- Admin: `POST /api/admin/legacy` — create a legacy entry.
- Admin: `PUT /api/admin/legacy/:id` — update a legacy entry.
- Admin: `DELETE /api/admin/legacy/:id` — delete a legacy entry.
- Admin: `POST /api/admin/legacy/:id/photos/:slot` — upload a legacy photo.
- Admin: `DELETE /api/admin/legacy/:id/photos/:slot` — remove a legacy photo.

### Gallery (`server/routes/gallery-routes.js`)

- Public: `GET /api/gallery` — list published gallery entries.
- Admin: `GET /api/admin/gallery` — list gallery entries.
- Admin: `POST /api/admin/gallery` — create a gallery entry.
- Admin: `PUT /api/admin/gallery/:id` — update a gallery entry.
- Admin: `DELETE /api/admin/gallery/:id` — delete a gallery entry.
- Admin: `POST /api/admin/gallery/:id/photos` — upload a gallery photo.
- Admin: `DELETE /api/admin/gallery/:id/photos/:photoId` — remove a gallery photo.
- Admin: `PUT /api/admin/gallery/:id/cover/:photoId` — set the cover photo.

## Notes

- Never commit `.env`; it contains environment-specific values.
- Static files in `src/data/` provide input for the seed scripts.
- More details: [Admin frontend](docs/ADMIN_FRONTEND.md), [Events API](docs/EVENTS_API.md),
  and [Team and project API](docs/TEAM_API.md).

# MITS Motorsports Admin Frontend

The admin panel is part of the existing Vite/React application. It does not
create a second frontend project.

## Routes

- `/admin/login` - admin sign-in
- `/admin` - dashboard and backend connection status
- `/admin/events` - event inventory and event creation
- `/admin/home` - homepage singleton editor
- `/admin/about` - about singleton editor
- `/admin/projects` - project list and project creation
- `/admin/team` - read-only team inventory
- `/admin/alumni` - editable alumni seasons and members
- `/admin/sponsors` - read-only sponsor inventory
- `/admin/gallery` - read-only gallery inventory
- `/admin/legacy` - read-only legacy inventory

## API routes used

The current backend route inventory, with every route marked public or admin,
is maintained in the README's API overview. Admin authentication is provided by
public `POST /api/admin/login` and authenticated `GET /api/admin/session`,
`POST /api/admin/logout`, and `POST /api/admin/password`.

The frontend still references `POST /api/admin/upload/:page`, but this backend
does not register that endpoint or separate `/api/admin/alumni` CRUD routes.
Implemented image upload/delete routes are nested under Projects/Team, Legacy,
and Gallery and are individually protected by the auth middleware.

The API client adds the Bearer token centrally and clears the session on a `401`
response. Normal browser session storage is used for the short-lived JWT and
admin user record; passwords are never stored.

Admin sessions have a fixed lifetime configured by `SESSION_HOURS` (8 hours by
default) and are not refreshed. Logout and password changes revoke tokens for
all devices; signing out from one device therefore signs out every device.
Expired admin API responses clear this tab's session and return to login.
Password changes require at least 12 characters and no more than 72 UTF-8 bytes.

## Environment

Set `VITE_API_URL` for the browser-facing API base URL. The example development
value is `http://localhost:5000/api`. Do not put JWT secrets, database
credentials, or admin passwords in `VITE_*` variables.

The backend uses the server-side variables in `.env.example`. The admin is
created privately with `npm run setup-admin` and its password is reset with
`npm run reset-admin-password`; neither operation has a public API route.

## Implemented

- Protected admin route tree with login redirect and logout
- Responsive industrial admin layout with sidebar and mobile drawer
- Dashboard counts from the available public collection endpoints
- Real backend connection indicator
- Home and About editors using only backend-supported fields
- Project creation using the existing backend contract
- Event inventory and creation using the authenticated admin event endpoints,
  including draft/published and registration-open/closed settings
- Event editing using the complete backend update payload while preserving the
  immutable slug and displaying seat-limit warnings
- Shared image uploader with drag/drop, preview, JPEG/PNG/WebP validation, and 5
  MB limit
- Loading, empty, error, and save feedback states
- Typed API models and centralized error handling

## Backend-dependent limitations

The current backend does not expose admin CRUD endpoints for TeamMember,
Sponsor, GalleryItem, or Legacy. Those screens intentionally show available
published data and mark themselves read-only rather than making fake requests.
Alumni is managed through `/admin/alumni`, and its public page reads the
server-backed `/api/projects/alumni` project.

Project update and delete endpoints are not exposed either, so the Projects
screen supports creation only. The backend should add and authorize those
endpoints before edit/delete controls are enabled.

## Local development

1. Start MongoDB and configure the server environment.
2. Start the API separately at the URL configured by `VITE_API_URL`.
3. Start the Vite app with `npm run dev`.
4. Visit `http://localhost:5173/admin/login`.

Run `npm run setup-admin` once on the server to create the configured admin.
The command prompts for a password and refuses to run when an admin already
exists. Run `npm run reset-admin-password` to replace the existing password.

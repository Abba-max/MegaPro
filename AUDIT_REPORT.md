# Eyang Estate: issues found and fixes

Audit and fixes on branch `eyangestateV3`, 2026-12-23.

> **Deploy these fixes and rotate secrets as soon as possible.** A server still running the older code is exposed to the security issues listed here.

`API` = `backend/apps/estate_app`, `UI` = `MegaPro1.1/Code/eyang-frontend/src/app`.

## How it was checked

- 81 backend tests pass, no missing migrations, the frontend builds.
- Run in a browser with a throwaway database: map, contact form, booking, live chat, owner dashboard, admin pages.
- Accepting a booking, the invoice PDF and public invoice verification are covered by tests only (PDF mocked).
- One older concurrency test fails now and then on SQLite.
- **Not tested:** Docker build, Redis/Celery worker, Cloudinary, real email, SMS and WhatsApp.

## Map and local setup

| # | Issue | Fix | Status |
|---|---|---|---|
| M0 | Local development loaded no data: CORS refused the `X-Visitor-Id` header | Header allowed in `settings.py` | Fixed |
| M1 | Clicking a map pin did not open its popup: markers were rebuilt on each click | Markers rebuilt only when the list changes; selection just swaps icons | Fixed |
| M2 | Popups closed when the pointer left a list card | Same as M1 | Fixed |
| M3 | "Voir sur la carte" side panel was a drawn SVG, not a map | Removed | Fixed |
| M4 | Every listing showed a generator and restaurant (`"0"` read as true) | Flags converted to real booleans; amenity filters corrected | Fixed |
| M5 | Raw translation keys on screen | Missing keys added | Fixed |
| M6 | Booking could default to yesterday; no confirmation shown | Local date used; confirmation and error messages shown | Fixed |

## Critical

| # | Issue | Fix | Status |
|---|---|---|---|
| C1 | Users could raise their own role and verification status | Those fields are read-only; admins use a separate serializer | Fixed |
| C2 | Reviews, contact requests and quick orders were open to anonymous read and change | Public create only; other access limited to the owner or an admin | Fixed |
| C3 | Public responses exposed owners' contact details and ID documents | Public serializer without them; private files served through expiring signed links | Fixed |
| C4 | Any user could edit other owners' rooms, supplements and equipment | Ownership checks on every write (`permissions.py`) | Fixed |
| C5 | Unsafe deployment defaults (debug, secret key, database and admin passwords) | `DEBUG` off by default, secrets required, existing admins never reset | Fixed |
| C6 | Stored script injection in map popups | Values escaped; only verified estates are public | Fixed |
| C7 | Quick-created owner accounts had a predictable default password | Random temporary password shown once | Fixed. Change existing accounts |

## High

| # | Issue | Fix | Status |
|---|---|---|---|
| H1 | Email confirmation also marked identity as approved | Separate `email_verified` field (migration `0024`) | Fixed. Review already verified owners |
| H2 | Users could create notifications for others | Notifications are read-only plus mark-read | Fixed |
| H3 | Any user could create listings; unverified ones were public | Owners and admins only; listings need approval, again after key edits | Fixed |
| H4 | No rate limiting | Limits on login, sign-up, password reset, public forms, activity, invoice check | Fixed |
| H5 | Image upload routes skipped validation | Shared type and size validation (`uploads.py`) | Fixed |
| H6 | Duplicate emails broke login and reset | Email must be unique | Fixed |
| H7 | Long-lived tokens that could not be revoked | 60 min access, rotation, blacklist, revoked on password change | Partly: WebSocket token still in the URL |
| H8 | Password reset and change skipped validators | Validators applied | Fixed |
| H9 | A database file was committed | Untracked and ignored | Partly: still in git history |
| H10 | Contact form sent nothing | Posts to the API and shows errors | Fixed |
| H11 | Incoming chat messages were not displayed | Full message broadcast | Fixed |
| H12 | Invoice verification could confirm a wrong number | Exact public lookup that returns minimal data | Fixed |
| H13 | Only about half the rooms could be quick-ordered | Availability check corrected | Fixed |
| H14 | Anonymous quick orders are accepted automatically | Rate limited and no longer marked as paid | **Open: needs a decision** |
| H15 | Accepted reservations could be edited or deleted freely | Update and delete disabled | Fixed |
| H16 | A double accept could take stock twice | Status read under a row lock | Fixed |
| H17 | Storage settings ignored; media not served in production | `STORAGES` setting; Django serves media; Cloudinary opt-in | Fixed |
| H18 | Emails, SMS and invoices lost when the broker was down | Fallback runs the task correctly | Fixed |

## Medium: backend

| Issue | Fix | Status |
|---|---|---|
| No validation of dates and room counts | Validated | Fixed |
| Editing an estate recreated its supplements | Updated in place | Fixed |
| Invoices showed equipment as absent | Booleans read correctly | Fixed |
| `limit` parameters and sign-up could return raw errors or 500 | Safe parsing; errors logged | Fixed |
| Closing one tab marked a chat user offline | Connections counted | Partly: still per server process |
| Outdated Django and DRF | Updated to patched releases | Fixed |
| Moderation differed between REST and WebSocket | Shared check (`moderation.py`) | Fixed |
| Two booking systems and duplicate fields | | Open |
| Supplements not included in `total_price` | | Open |
| No pagination; N+1 queries; backfill inside a GET | | Open |
| Email errors swallowed; `print` and bare `except` | | Open |
| `api_views.py` too large | | Open |
| Activity data has no retention period or consent | | Open |

## Medium: frontend and UX

| Issue | Fix | Status |
|---|---|---|
| Private data cached for 5 minutes | Only the public catalogue is cached | Fixed |
| Sessions dropped when the token expired | Single shared refresh, also for WebSocket reconnects | Fixed |
| Missing translations | Added in French and English | Fixed (the two files still differ in unused keys) |
| Accessibility: zoom, page language, keyboard, image text | Zoom enabled, language follows the choice, keyboard access added | Fixed for the items found |
| Screens not redrawing after server responses | `zone.js` loaded through `angular.json` | Fixed |
| Bundle about 643 kB (budget 500 kB); 34 MB of media | | Open |
| Large components, `any`, no `OnPush`, subscription cleanup, `!important` | | Open |

## Low and housekeeping

| Issue | Fix | Status |
|---|---|---|
| Tracked `.pyc` files | Untracked | Fixed |
| No CI | `.github/workflows/ci.yml` runs tests and builds | Fixed |
| Logout without a user crashed | Guard added | Fixed |
| Few frontend tests | | Open |
| Local debug scripts in `backend/` can send real messages | Not committed, left on disk | Open: delete them |
| Invoice PDFs fetch their QR code from an outside service, which can time out and receives the invoice link | | Open: generate locally |

## New: WhatsApp on reservations

Sent when a customer submits a booking (not when the owner accepts it).

- **Without credentials:** the booking screen shows "Confirmer sur WhatsApp". The customer presses Send, and customer service receives it.
- **With the WhatsApp Business Cloud API:** the customer (their profile phone number) and customer service are messaged automatically. Set in `backend/.env`:

```
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_TEMPLATE_CUSTOMER=
WHATSAPP_TEMPLATE_SERVICE=
WHATSAPP_TEMPLATE_LANG=fr
WHATSAPP_CUSTOMER_SERVICE_NUMBER=237652552561
```

Create both templates in Meta Business Manager; without them Meta only delivers to people who wrote to you in the last 24 hours. Body variables, in order:

- Customer: first name, booking number, estate, room, arrival, departure.
- Customer service: booking number, customer name, phone, estate, room, arrival, departure.

The sending number must differ from the customer service number. A customer without a phone number gets no message.

## Deployment checklist

1. Set `SECRET_KEY` in `backend/.env`, and `POSTGRES_PASSWORD` in a `.env` next to `docker-compose.yml`. An existing Postgres volume keeps its old password until you change it in the database.
2. Run `migrate`.
3. Everyone is logged out once. Unverified estates stay hidden until an admin approves them.
4. `DEBUG` is off, so cookies are secure-only: Django admin login may fail over plain HTTP.
5. Change every admin, database and owner password that ever had a default, rotate API keys, and check for unexpected superusers and verified owners.

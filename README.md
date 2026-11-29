# FreshClock — Food expiry tracker

Track opened food, refrigerated leftovers and expiry dates to reduce household food waste. A static website: HTML, CSS and vanilla JavaScript only. No backend, no accounts, no external requests. All data stays in the browser (localStorage), and a service worker makes it work offline after the first load.

## Pages

- **Dashboard** — live counts (Total Items, Within Date, Expiring Soon, Past Expiry), up to five items needing attention, an upcoming-expiry timeline, recently added items, and a Quick Add button. Starts with a helpful empty state.
- **My Food** — create, edit, duplicate, search and delete food records. Each record has a name, category (Dairy, Meat, Vegetables, Fruit, Leftovers, Snacks, Other), storage location (Fridge, Freezer, Pantry, Other), optional purchase and opened/prepared dates, a required expiry or use-by date, and optional notes. Filter by category, location and expiry status; sort by nearest expiry, recently added, or alphabetical.
- **Use First** — active items prioritised by expiry date, with days remaining or days past expiry. Mark items as consumed or discarded (discard needs confirmation). Keeps a history of consumed and discarded items, plus monthly food-waste counts.
- **Settings** — light, dark and system themes; expiry warning threshold (1, 2, 3, 5 or 7 days, default 3); JSON backup export and strictly validated import; CSV export of food records and history; delete-all gated on typing DELETE.

## Expiry logic

All dates are local calendar dates (`YYYY-MM-DD`); the app never compares UTC instants.

- **Within Date** — expiry is beyond the warning threshold.
- **Expiring Soon** — expiry is within the warning threshold (and not today).
- **Expires Today** — expiry date equals today.
- **Past Expiry** — expiry date is before today.

Consumed and discarded items are excluded from active statistics. Dates are the dates you enter: food within its recorded date is not guaranteed safe to eat, so check it before you eat it. The app never invents expiry dates.

## Dates and validation

- Name: 2–100 characters. Category and storage location are required.
- Expiry date is required and must be a valid calendar date (29 Feb only in leap years).
- Purchase and opened dates are optional and can never be in the future.
- Notes: up to 500 characters.
- A corrupted localStorage copy is preserved under `freshclock-v1.corrupt` instead of being thrown away, and Settings offers it as a download.

## Backup and export

- JSON backup: `{ app: "freshclock", version: 1, exportedAt, settings, items }`. Import is strictly validated — a bad file is rejected whole and current data stays untouched.
- CSV export for the food list and for history. Cells starting with `=`, `+`, `-`, `@`, tab or carriage return are neutralised against spreadsheet formula injection.

## Files

- `index.html` — app shell and all four pages
- `styles.css` — design tokens, light/dark themes, responsive layout
- `app.js` — UI, routing, CRUD, dialogs
- `date-utils.js` — local-date parsing, formatting and day math
- `logic.js` — expiry status, validation, filtering, sorting, waste stats
- `storage.js` — localStorage persistence with corrupt-data preservation
- `backup.js` — JSON backup validation and CSV export
- `sw.js` — cache-first service worker for offline use
- `manifest.webmanifest` — installable app manifest
- `assets/icon-192.png`, `assets/icon-512.png` — app icons

## Tests

Run from the project root:

- `npm test` — Node unit tests (dates, expiry logic, validation, storage, backup)
- `npm run test:browser` — headless Firefox acceptance tests over local HTTP
- `npm run test:responsive` — layout checks at 320px and 1920px
- `npm run test:verify` — persistence across browser restart, keyboard-only use, full offline flow, history preservation

## Design

Primary `#0D9488` (buttons and small text use the darker `#0F766E` for contrast), sidebar `#134E4A`, background `#F8FAFC`, success `#16A34A`, warning `#D97706` (warning text `#92400E` on light backgrounds), danger `#DC2626`. Dark mode: background `#0F172A`, cards `#1E293B`. System font stack, 600–700 weight headings, 14–16px body, 12px radii, 44px minimum touch targets, visible focus, reduced-motion support. Desktop uses sidebar navigation; mobile uses bottom navigation with stacked cards.

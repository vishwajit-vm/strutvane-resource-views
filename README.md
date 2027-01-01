# strutvane-resource-views

> **Status: 0.1 ready for its first release** (branch `feat/resource-views-0.1`, not on npm yet). Design: hub [RFC-0037](https://github.com/vishwajit-vm/strutvane/blob/main/docs/rfcs/0037-resource-views.md) (accepted). Built and tested against `@strutvane/framework` 0.6.2; `@strutvane/ui` 0.6.0 draws both screen types.

**Kanban boards and calendars** over any model of a [Strutvane](https://github.com/vishwajit-vm/strutvane) app, in the spirit of Filament's Flowforge and FullCalendar plugins. Every card and every drag goes through the model's own CRUD API, so its policy, validation and tenancy decide; this package adds no endpoint of its own.

| | |
|---|---|
| Package | `@strutvane/resource-views` |
| Needs | `@strutvane/framework` `^0.6.0` (peer: its model catalog decides who sees a screen); `@strutvane/ui` `^0.6.0` to draw the `resource-board` and `resource-calendar` screens |
| Part of | [Strutvane](https://github.com/vishwajit-vm/strutvane), a TypeScript framework and package ecosystem for B2B apps, in the spirit of Laravel |
| Docs | https://vishwajit-vm.github.io/strutvane-docs/ |
| License | MIT © Vishwajit Mall |

## What you get

- **Boards:** one lane per value of an `enum` column. Drag a card to another lane to change the value; with a `double` (recommended) or integer `position` column, drag to reorder inside a lane. Each lane loads its own pages. Rows whose enum column is `NULL` are not on the board, and no drag sets `NULL`.
- **Calendars:** month and week views over a `date` or `timestamp` column, with an optional end column. Drag an event to reschedule it; the duration and the wall-clock time are kept.
- **No bypass:** lanes and ranges are list requests to the resource's API (`GET /api/<resource>?filter…`), and a drag is a `PATCH /api/<resource>/<id>` with only the view's own columns. The resource's policy, `fillable` list, form request and tenant scope apply to every request.
- **Optimistic, with rollback:** a drag shows at once and snaps back with the server's reason if the server refuses it. A throttled drag (429) snaps back and can be retried after the server's `Retry-After`. A reorder changes at most 20 rows; a fuller lane must be renumbered first.
- **Keyboard drag and drop** (WCAG 2.1.1, 4.1.3): Space or Enter lifts, the arrows move, Space or Enter drops, Escape cancels; every step is announced in a live region.
- **No look of its own:** screens are data in the framework manifest; the renderer draws them with the app's design tokens (Crisp, Vivid or Strata).

## Install

```text
node strut install:resource-views   # config/resource-views.ts, app/views/index.ts, the provider
```

Then declare views on your own models in `app/views/index.ts`:

```ts
import { defineBoard, defineCalendar, type ResourceView } from '@strutvane/resource-views'
import { Deal } from '../models/deal.ts'
import { Visit } from '../models/visit.ts'

export const views: readonly ResourceView[] = [
  defineBoard({ name: 'pipeline', label: 'Pipeline', model: Deal, groupBy: 'stage', position: 'position', fields: ['amount'] }),
  defineCalendar({ name: 'visits', label: 'Site visits', model: Visit, start: 'starts_at', end: 'ends_at' }),
]
```

The columns a drag changes must be in the model's `fillable` list. Columns named like a privilege (`starts_at`, `*_by`, `is_*`, `owner_id`) must also be in `allowSensitive`, as for any API write.

The views have one source: the installer's provider passes them as `createResourceViewsProvider({ views })`, which binds `ResourceViewsToken`. Bind the token yourself or pass `views`, never both: giving both stops the boot (`resource_views_duplicate_source`).

**Indexes** keep big tables fast: `(stage, position, id)` for a board and `(starts_at)` for a calendar, in a migration of your own.

## Who sees what

- A view's screen is shown to users who hold the model's `<model>.viewAny` permission (`deal.viewAny`) **and** whom the model's own policy lets list it (its `viewAny`, read through the framework's model catalog). Both must hold, so a screen never names a resource the API would refuse to list.
- A resource the API serves to admins only through a route gate (`can:`, `role`) has no usable entry in the model catalog, so its views are hidden from everyone, admins included. Put the rule in the model's policy instead, and the view follows it.
- Declare a view on the model class the API serves (import it from `app/models`). A view on a second class for the same table is hidden and reported, because its columns could differ from the served class's.
- A view with its own `permission` needs that permission in addition to the policy check: it can only narrow who sees the screen. The app logs `resource_views.custom_permission` (info) once.
- Each card is a row the resource's policy lets the user see; a lane's count counts only those rows.
- Keep a view's columns to fields every viewer may read: if the policy's `readableFields` hides one of them from someone, the renderer shows "not available" to that person instead of requesting it (closed, nothing leaks).
- A drag the policy refuses (403), a value the validation refuses (422) or a row that is gone or in another tenant (404) snaps back with the reason.

## Checked at boot

Views are checked against the model when the app starts: the grouping column must be a fillable enum the API can filter, the position a fillable, sortable number, the calendar columns sortable dates or timestamps of one kind, and no view may use a hidden column or the tenant column. A view that doesn't fit is switched off and logged through the framework logger (`resource_views.view_invalid`, with its file and line; locally the console channel shows it); the app and every other view keep working. The same happens when the model catalog has no usable class for the view's table.

Lane labels are catalog texts: translate `resource-views.view.<name>.lane.<value>` in your own catalog. A value that can't be one lowercase key segment (an uppercase letter, a space, a dot, a non-ASCII letter) uses `lane.-<first 16 hex digits of its SHA-256>` instead, so the key always follows the value, never its position.

A lane value is sent back unchanged as a filter and a write, so an enum value with control or invisible characters, or with leading, trailing or repeated spaces, switches the board off at boot (with a message) instead of being served.

## Settings (`config/resource-views.ts`)

| Key | Default | What |
|---|---|---|
| `enabled` | `true` | Register the view screens at all |
| `uiPath` | `'/views'` | Where the admin shows the views: `<uiPath>/<name>` |
| `navigation` | `true` | One sidebar entry per view |
| `navigationGroup` | `'Views'` | The sidebar group heading |

No `.env` keys, no migrations, no routes.

## For renderers

`@strutvane/resource-views/client` holds the reference behaviour of both screen types, framework-free: the list queries, position planning, optimistic state with rollback, move bodies that refuse other columns, response outcomes, the keyboard state machines and the calendar arithmetic. The screen members are documented in RFC-0037 §4.3.

`@strutvane/resource-views/vectors/client.json` holds the same behaviour as JSON test vectors (move plans, list queries, calendar grids, reschedules, response outcomes, `Retry-After`, refused move bodies), so a renderer that can't import this package, like `@strutvane/ui`, runs them in its own tests.

## Development

`npm ci` then `npm run ci` (Biome, tsc, Vitest with coverage, tsdown). No Docker: the tests boot a real Application with the framework's CRUD API on SQLite (`node:sqlite`) and PGlite.

## Author

Strutvane is created and maintained by **Vishwajit Mall** — [@vishwajitvm](https://github.com/vishwajitvm) · vishwajitmall50@gmail.com

Trademarks: see [TRADEMARKS.md](TRADEMARKS.md).

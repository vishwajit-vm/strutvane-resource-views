# strutvane-resource-views

> **Status: 0.1 in development** (branch `feat/resource-views-0.1`, not on npm yet). Design: hub [RFC-0037](https://github.com/vishwajit-vm/strutvane/blob/main/docs/rfcs/0037-resource-views.md) (draft).

**Kanban boards and calendars** over any model of a [Strutvane](https://github.com/vishwajit-vm/strutvane) app, in the spirit of Filament's Flowforge and FullCalendar plugins. Every card and every drag goes through the model's own CRUD API, so its policy, validation and tenancy decide; this package adds no endpoint of its own.

| | |
|---|---|
| Package | `@strutvane/resource-views` |
| Needs | `@strutvane/framework` `^0.5.0` (peer); a renderer for the `resource-board` and `resource-calendar` screen types (`@strutvane/ui`, follow-up work) |
| License | MIT |

## What you get

- **Boards:** one lane per value of an `enum` column. Drag a card to another lane to change the value; with an integer or double `position` column, drag to reorder inside a lane. Each lane loads its own pages.
- **Calendars:** month and week views over a `date` or `timestamp` column, with an optional end column. Drag an event to reschedule it; the duration and the wall-clock time are kept.
- **No bypass:** lanes and ranges are list requests to the resource's API (`GET /api/<resource>?filter…`), and a drag is a `PATCH /api/<resource>/<id>` with only the view's own columns. The resource's policy, `fillable` list, form request and tenant scope apply to every request.
- **Optimistic, with rollback:** a drag shows at once and snaps back with the server's reason if the server refuses it.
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

## Who sees what

- A view's screen is shown to users with the model's `<model>.viewAny` permission (`deal.viewAny`), or the `permission` you give the view.
- Each card is a row the resource's policy lets the user see; a lane's count counts only those rows.
- A view with its own `permission` is shown to holders of that permission even if they may not list the model: they see its column names and lane values (never rows). The app logs `resource_views.custom_permission` as a reminder.
- Keep a view's columns to fields every viewer may read: if the policy's `readableFields` hides one of them from someone, that person's lanes answer 422 (closed, nothing leaks).
- A drag the policy refuses (403), a value the validation refuses (422) or a row that is gone or in another tenant (404) snaps back with the reason.

## Checked at boot

Views are checked against the model when the app starts: the grouping column must be a fillable enum the API can filter, the position a fillable, sortable number, the calendar columns sortable dates or timestamps of one kind, and no view may use a hidden column or the tenant column. A view that doesn't fit is switched off and logged (`resource_views.view_invalid`, with its file and line); the app and every other view keep working.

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

## Development

`npm ci` then `npm run ci` (Biome, tsc, Vitest with coverage, tsdown). No Docker: the tests boot a real Application with the framework's CRUD API on SQLite (`node:sqlite`) and PGlite.

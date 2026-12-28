---
"@strutvane/resource-views": minor
---

First release (RFC-0037): Kanban boards (`defineBoard`) and month/week calendars (`defineCalendar`) over any model, checked against the model's schema at boot and registered as `resource-board` / `resource-calendar` admin screens for `@strutvane/ui`. Every read and drag goes through the resource's own CRUD API, so its policy, validation and tenancy apply. `@strutvane/resource-views/client` is the framework-free reference behaviour for renderers (queries, position planning, optimistic moves with rollback, keyboard drag and drop, calendar arithmetic). `node strut install:resource-views` installs and uninstalls it.

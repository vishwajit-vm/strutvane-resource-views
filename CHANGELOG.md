# @strutvane/resource-views

## 0.1.0

### Minor Changes

- e2c7fb4: First release (RFC-0037): Kanban boards (`defineBoard`) and month/week calendars (`defineCalendar`) over any model, checked against the model's schema at boot and registered as `resource-board` / `resource-calendar` admin screens for `@strutvane/ui`, each shown only to actors who hold the view's permission and whom the resource's own policy lets list it (framework 0.6 model catalog). Every read and drag goes through the resource's own CRUD API, so its policy, validation and tenancy apply. `@strutvane/resource-views/client` is the framework-free reference behaviour for renderers (queries, position planning, optimistic moves with rollback, keyboard drag and drop, calendar arithmetic), also published as JSON test vectors (`@strutvane/resource-views/vectors/client.json`). `node strut install:resource-views` installs and uninstalls it.

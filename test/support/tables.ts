// The generated `.strutvane/types/models.d.ts` of the test app: it tells the framework's typed
// `Model('tasks')` which columns exist (declaration merging into TableRegistry).

/** A row of `tasks`. */
export interface TaskRow {
  id: number
  tenant_id?: string
  title: string
  status: 'todo' | 'doing' | 'done'
  position: number
  owner_id: string | null
  secret_note: string | null
  created_at: Date | null
  updated_at: Date | null
}
/** What creating a task takes. */
export interface NewTask {
  title: string
  status?: 'todo' | 'doing' | 'done'
  position?: number
  owner_id?: string | null
  secret_note?: string | null
}

/** A row of `visits`. */
export interface VisitRow {
  id: number
  tenant_id?: string
  title: string
  starts_at: Date
  ends_at: Date | null
  owner_id: string | null
  created_at: Date | null
  updated_at: Date | null
}
/** What creating a visit takes. */
export interface NewVisit {
  title: string
  starts_at: Date
  ends_at?: Date | null
  owner_id?: string | null
}

/** A row of `holidays`. */
export interface HolidayRow {
  id: number
  tenant_id?: string
  name: string
  day: string
}
/** What creating a holiday takes. */
export interface NewHoliday {
  name: string
  day: string
}

/** A row of `site_visits`. */
export interface SiteVisitRow {
  id: number
  tenant_id?: string
  title: string
  day: string
}
/** What creating a site visit takes. */
export interface NewSiteVisit {
  title: string
  day: string
}

/** A row of `notes`. */
export interface NoteRow {
  id: number
  tenant_id?: string
  title: string
  status: 'open' | 'closed'
}
/** What creating a note takes. */
export interface NewNote {
  title: string
  status?: 'open' | 'closed'
}

declare module '@strutvane/framework/database' {
  interface TableRegistry {
    tasks: { row: TaskRow; insert: NewTask; update: Partial<NewTask>; json: object }
    visits: { row: VisitRow; insert: NewVisit; update: Partial<NewVisit>; json: object }
    holidays: { row: HolidayRow; insert: NewHoliday; update: Partial<NewHoliday>; json: object }
    site_visits: {
      row: SiteVisitRow
      insert: NewSiteVisit
      update: Partial<NewSiteVisit>
      json: object
    }
    notes: { row: NoteRow; insert: NewNote; update: Partial<NewNote>; json: object }
  }
}

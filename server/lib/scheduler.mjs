/**
 * Scheduler skeleton (PRD P1 / Section 06 / risks). Runs the night-tier jobs
 * (day plan ~6am, reflection nightly) and ICS polling (~15 min). Includes a
 * catch-up window: on wake, if a scheduled job for today was missed (laptop
 * asleep at 6am), run it once. Plan jobs are idempotent per day.
 *
 * Dependency-free (a tiny interval-based cron) so it runs anywhere. node-cron
 * could drop in behind the same enqueue calls.
 */

export class Scheduler {
  /**
   * @param opts { enqueuePlan, enqueueReflection, syncCalendar, now,
   *               db, planHour, reflectionHour, calendarIntervalMs }
   */
  constructor(opts = {}) {
    this.enqueuePlan = opts.enqueuePlan ?? (() => {})
    this.enqueueReflection = opts.enqueueReflection ?? (() => {})
    this.syncCalendar = opts.syncCalendar ?? (async () => {})
    this.now = opts.now ?? (() => new Date())
    this.db = opts.db
    this.planHour = opts.planHour ?? 6
    this.reflectionHour = opts.reflectionHour ?? 22
    this.calendarIntervalMs = opts.calendarIntervalMs ?? 15 * 60 * 1000
    this.timers = []
  }

  _ranKey(name, date) {
    return `sched:${name}:${date}`
  }

  _hasRun(name, date) {
    if (!this.db) return false
    return Boolean(this.db.prepare("SELECT 1 FROM kv WHERE key=?").get(this._ranKey(name, date)))
  }

  _markRun(name, date) {
    if (!this.db) return
    this.db.prepare("INSERT OR REPLACE INTO kv (key,value) VALUES (?,?)").run(this._ranKey(name, date), String(Date.now()))
  }

  /** The catch-up tick: idempotently runs due-today jobs if their hour passed. */
  async tick() {
    const now = this.now()
    const date = dateKey(now)
    const hour = now.getHours()

    if (hour >= this.planHour && !this._hasRun("plan", date)) {
      await this.enqueuePlan(date)
      this._markRun("plan", date)
    }
    if (hour >= this.reflectionHour && !this._hasRun("reflection", date)) {
      await this.enqueueReflection(date)
      this._markRun("reflection", date)
    }
  }

  start() {
    // Calendar polling.
    this.timers.push(
      setInterval(() => {
        this.syncCalendar().catch(() => {})
      }, this.calendarIntervalMs)
    )
    // Minute tick drives the catch-up window for plan/reflection.
    this.timers.push(
      setInterval(() => {
        this.tick().catch(() => {})
      }, 60 * 1000)
    )
    // Run once on boot for immediate catch-up.
    this.tick().catch(() => {})
    this.syncCalendar().catch(() => {})
  }

  stop() {
    for (const t of this.timers) clearInterval(t)
    this.timers = []
  }
}

function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function pad(n) {
  return String(n).padStart(2, "0")
}

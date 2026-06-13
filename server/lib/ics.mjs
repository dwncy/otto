/**
 * ICS feed ingestion (PRD F4 / P3). Pull-first, key-free: subscribe to ICS
 * URLs (Google/Outlook export), poll on a ~15-minute timer, parse VEVENTs.
 *
 * A minimal, dependency-free VEVENT parser — enough for SUMMARY/DTSTART/DTEND.
 * Events become immovable blocks in the Day Plan.
 */

/** Parse an ICS string into events. Pure function — unit-testable. */
export function parseICS(text) {
  const events = []
  // Unfold lines (RFC5545: continuation lines start with space/tab).
  const lines = String(text).replace(/\r\n[ \t]/g, "").split(/\r?\n/)
  let cur = null
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") cur = {}
    else if (line === "END:VEVENT") {
      if (cur && cur.start && cur.end) events.push(finalize(cur))
      cur = null
    } else if (cur) {
      const idx = line.indexOf(":")
      if (idx === -1) continue
      const rawKey = line.slice(0, idx)
      const val = line.slice(idx + 1)
      const key = rawKey.split(";")[0]
      if (key === "SUMMARY") cur.title = val
      else if (key === "UID") cur.uid = val
      else if (key === "DTSTART") cur.start = parseDate(val, rawKey)
      else if (key === "DTEND") cur.end = parseDate(val, rawKey)
    }
  }
  return events.filter((e) => e.start && e.end)
}

function parseDate(val, rawKey) {
  // Forms: 20260613T090000Z, 20260613T090000, 20260613 (all-day)
  const m = val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/)
  if (!m) {
    const d = new Date(val)
    return Number.isNaN(d.getTime()) ? null : d.getTime()
  }
  const [, y, mo, d, h = "0", mi = "0", s = "0", z] = m
  if (z || /Z/.test(val)) {
    return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)
  }
  return new Date(+y, +mo - 1, +d, +h, +mi, +s).getTime()
}

function finalize(e) {
  const startDate = new Date(e.start)
  const dateKey = `${startDate.getFullYear()}-${pad(startDate.getMonth() + 1)}-${pad(startDate.getDate())}`
  return {
    uid: e.uid ?? `${e.start}-${e.title ?? ""}`,
    title: e.title ?? "(untitled event)",
    start: e.start,
    end: e.end,
    date: dateKey,
  }
}

function pad(n) {
  return String(n).padStart(2, "0")
}

/** Convert a stored event row to minutes-from-midnight for the planner. */
export function eventToBlock(row) {
  const s = new Date(row.start)
  const e = new Date(row.end)
  return {
    title: row.title,
    start: s.getHours() * 60 + s.getMinutes(),
    end: e.getHours() * 60 + e.getMinutes(),
  }
}

/** Fetch + parse + upsert events for a list of feed URLs. */
export async function syncFeeds(db, feeds, fetchImpl = fetch) {
  let count = 0
  for (const url of feeds) {
    try {
      const res = await fetchImpl(url)
      if (!res.ok) continue
      const text = await res.text()
      const events = parseICS(text)
      const upsert = db.prepare(
        "INSERT OR REPLACE INTO events (id,feed,title,start,end,date) VALUES (?,?,?,?,?,?)"
      )
      const tx = db.transaction((evs) => {
        for (const ev of evs) {
          upsert.run(`${url}::${ev.uid}`, url, ev.title, ev.start, ev.end, ev.date)
          count++
        }
      })
      tx(events)
    } catch {
      // Feed unreachable — skip, pull again next cycle.
    }
  }
  return count
}

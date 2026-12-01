/** Analysts work in Estonian time, so date-only filters use this zone. */
export const TIME_ZONE = 'Europe/Tallinn'

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/u
const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function offsetAt(instant) {
  const values = Object.fromEntries(parts.formatToParts(instant).map(part => [part.type, part.value]))
  const local = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute, values.second)
  return local - Math.floor(instant / 1000) * 1000
}

/** Returns the instant at which the given calendar day starts in Estonian time. */
function dayStart(year, month, day) {
  const guess = Date.UTC(year, month - 1, day)
  const first = guess - offsetAt(guess)
  const second = guess - offsetAt(first)
  return first === second ? first : Math.min(first, second)
}

/**
 * Converts a filter value to milliseconds. A date means the start of that day
 * for a lower bound and the last millisecond of that day for an upper bound.
 */
export function boundary(value, edge) {
  const date = DATE_ONLY.exec(value)
  if (!date) return Date.parse(value)
  const [year, month, day] = date.slice(1).map(Number)
  return edge === 'start' ? dayStart(year, month, day) : dayStart(year, month, day + 1) - 1
}

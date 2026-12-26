const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
const date = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long' })

/** Says when the next review is, in the student's own time zone. */
export function reviewLabel(time: string, now = new Date()) {
  const due = new Date(time)
  if (due <= now) return 'Next review: due now'

  const daysAhead = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toDateString()
  let day = `on ${date.format(due)}`
  if (due.toDateString() === daysAhead(0)) day = 'today'
  else if (due.toDateString() === daysAhead(1)) day = 'tomorrow'
  return `Next review: ${day} at ${clock.format(due)}`
}

const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
const date = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long' })

/** Such as "tomorrow at 9:00 am", in the student's own time zone. */
function dayAndTime(due: Date, now: Date) {
  const daysAhead = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days).toDateString()
  let day = `on ${date.format(due)}`
  if (due.toDateString() === daysAhead(0)) day = 'today'
  else if (due.toDateString() === daysAhead(1)) day = 'tomorrow'
  return `${day} at ${clock.format(due)}`
}

/** Says when the next review is. */
export function reviewLabel(time: string, now = new Date()) {
  const due = new Date(time)
  return due <= now ? 'Smriti can ask you again now' : `Smriti asks you again ${dayAndTime(due, now)}`
}

/** Says when to try again. A daily limit can mean hours, which nobody counts in seconds. */
export function waitLabel(seconds: number, now: Date) {
  if (seconds < 60) return `in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  return dayAndTime(new Date(now.getTime() + seconds * 1000), now)
}

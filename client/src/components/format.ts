export function formatStatus(value: string): string {
 return value.trim().replace(/[_\s]+/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
}

export function formatDate(value: string): string {
 const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value)
 if (!match) return value
 const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00Z`)
 return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}` ? value : new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

export function noticeSummary(description: string): string {
 const clean = description.replace(/\s+/g, ' ').trim()
 return (clean.match(/[^.!?]+(?:[.!?]+|$)/g) || []).slice(0, 2).join(' ').replace(/\s+/g, ' ').trim()
}

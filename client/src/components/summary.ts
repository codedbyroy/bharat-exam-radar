export function noticeSummary(description: string): string {
 const clean = description.replace(/\s+/g, ' ').trim()
 const protectedText = clean.replace(/\b(?:[BM]\.(?:Tech|Sc|E|Com|A)\b|(?:Dr|Rs|No|Govt)\.|[A-Z]\.)/gi, match => match.replace(/\./g, '\uE000'))
 return (protectedText.match(/[^.!?]+(?:[.!?]+|$)/g) || []).slice(0, 2).join(' ').replace(/\uE000/g, '.').replace(/\s+/g, ' ').trim()
}

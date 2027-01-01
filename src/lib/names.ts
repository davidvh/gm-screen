/** Characters reserved for `[[wiki links]]`. */
export const reservedCharacters = /[[\]|]/g

export function cleanName(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim()
}

export function nameKey(name: string): string {
  return cleanName(name).toLowerCase()
}

export function splitList(text: string): string[] {
  return text.split(',').map(cleanName).filter(Boolean)
}

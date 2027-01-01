/** Characters reserved for `[[wiki links]]`. */
export const reservedCharacters = /[[\]|]/g

export function cleanName(name: string): string {
  return name.normalize('NFC').replace(/\s+/g, ' ').trim()
}

export function nameKey(name: string): string {
  return cleanName(name).toLowerCase()
}

/** Comma separated; an entry in double quotes may itself contain commas. */
export function splitList(text: string): string[] {
  const entry = /\s*(?:"((?:[^"]|"")*)"\s*(?=,|$)|([^,]*))(?:,|$)/gy
  return [...text.matchAll(entry)]
    .map((match) => cleanName(match[1]?.replaceAll('""', '"') ?? match[2]))
    .filter(Boolean)
}

export function formatList(values: string[]): string {
  return values
    .map((value) =>
      value.includes(',') || value.startsWith('"')
        ? `"${value.replaceAll('"', '""')}"`
        : value,
    )
    .join(', ')
}

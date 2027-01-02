export const routes = [
  { id: 'library', label: 'Library' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'settings', label: 'Settings' },
] as const

export type RouteId = (typeof routes)[number]['id']

const segments = (hash: string) => hash.replace(/^#\/?/, '').split('/')

export function parseRoute(hash: string): RouteId {
  const [segment] = segments(hash)
  return routes.find((route) => route.id === segment)?.id ?? 'library'
}

export function parseItemId(hash: string): string | undefined {
  return segments(hash)[1] || undefined
}

export const routes = [
  { id: 'library', label: 'Library' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'settings', label: 'Settings' },
] as const

export type RouteId = (typeof routes)[number]['id']

export function parseRoute(hash: string): RouteId {
  const segment = hash.replace(/^#\/?/, '').split('/')[0]
  return routes.find((route) => route.id === segment)?.id ?? 'library'
}

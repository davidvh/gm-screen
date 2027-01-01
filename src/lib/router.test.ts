import { describe, expect, it } from 'vitest'
import { parseRoute } from './router'

describe('parseRoute', () => {
  it('reads the first hash segment', () => {
    expect(parseRoute('#/campaigns')).toBe('campaigns')
    expect(parseRoute('#/settings/backup')).toBe('settings')
  })

  it('falls back to the library for empty or unknown hashes', () => {
    expect(parseRoute('')).toBe('library')
    expect(parseRoute('#/nope')).toBe('library')
  })
})

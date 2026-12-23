import { describe, expect, it } from 'vitest'
import { resolveTheme } from '../src/app/theme'

describe('resolveTheme', () => {
  it('uses the uTools theme instead of the system preference in system mode', () => {
    expect(resolveTheme('system', false, true)).toBe('light')
    expect(resolveTheme('system', true, false)).toBe('dark')
  })

  it('falls back to the system preference when the host cannot report its theme', () => {
    expect(resolveTheme('system', undefined, false)).toBe('light')
    expect(resolveTheme('system', undefined, true)).toBe('dark')
  })

  it('keeps explicit themes independent of both host and system', () => {
    expect(resolveTheme('light', true, true)).toBe('light')
    expect(resolveTheme('dark', false, false)).toBe('dark')
  })
})

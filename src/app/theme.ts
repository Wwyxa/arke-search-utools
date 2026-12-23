export const themeOptions = [
  { value: 'system', label: '跟随 uTools' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
] as const

export type Theme = (typeof themeOptions)[number]['value']

export function resolveTheme(
  theme: Theme,
  utoolsDark: boolean | undefined,
  systemDark: boolean,
): 'light' | 'dark' {
  if (theme === 'dark') return 'dark'
  if (theme === 'light') return 'light'
  return (utoolsDark ?? systemDark) ? 'dark' : 'light'
}

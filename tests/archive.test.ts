import { describe, expect, it } from 'vitest'
import { parseArchiveListing } from '../bridge/preview/archive'

describe('archive preview', () => {
  it('parses directory listings and normalizes paths', () => {
    expect(parseArchiveListing('docs/\r\ndocs\\readme.md\r\n./src/main.ts\r\n')).toEqual({
      entries: [
        { path: 'docs/', isDir: true },
        { path: 'docs/readme.md', isDir: false },
        { path: 'src/main.ts', isDir: false },
      ],
      truncated: false,
    })
  })

  it('removes control characters from entry names', () => {
    expect(parseArchiveListing('safe\u0000name.txt\n')).toEqual({
      entries: [{ path: 'safename.txt', isDir: false }],
      truncated: false,
    })
  })

  it('keeps the first 5000 entries and marks longer listings as truncated', () => {
    const output = Array.from({ length: 5001 }, (_, index) => `file-${index}.txt`).join('\n')
    const listing = parseArchiveListing(output)
    expect(listing.truncated).toBe(true)
    expect(listing.entries).toHaveLength(5000)
  })
})

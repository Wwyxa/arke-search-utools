import { describe, expect, it } from 'vitest'
import { revealRow } from '../src/results/scroll'

function element(top: number, bottom: number, scrollTop = 0) {
  return {
    getBoundingClientRect: () => ({ top, bottom }),
    scrollTop,
  }
}

describe('revealRow', () => {
  it('scrolls down only by the hidden part of a row', () => {
    const scroller = element(0, 100, 40)
    revealRow(scroller, element(90, 130))
    expect(scroller.scrollTop).toBe(70)
  })

  it('scrolls up only by the hidden part of a row', () => {
    const scroller = element(20, 120, 50)
    revealRow(scroller, element(10, 40))
    expect(scroller.scrollTop).toBe(40)
  })

  it('leaves an already visible row in place', () => {
    const scroller = element(0, 100, 40)
    revealRow(scroller, element(30, 60))
    expect(scroller.scrollTop).toBe(40)
  })
})

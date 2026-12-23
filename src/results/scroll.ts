interface ScrollElement {
  getBoundingClientRect(): { top: number; bottom: number }
  scrollTop: number
}

export function revealRow(scroller: ScrollElement, row: ScrollElement) {
  const viewport = scroller.getBoundingClientRect()
  const target = row.getBoundingClientRect()
  if (target.top < viewport.top) scroller.scrollTop += target.top - viewport.top
  else if (target.bottom > viewport.bottom) scroller.scrollTop += target.bottom - viewport.bottom
}

import { Component, createRef, type ReactNode } from 'react'
import type { EvidenceLog } from '../../lib/evidenceGroups'

type Anchor = { element: HTMLElement; top: number }

/** Keeps the first surviving visible card or header in place through background list changes. */
export class EvidenceScrollAnchor extends Component<{ logs: EvidenceLog[]; children: ReactNode }> {
  private list = createRef<HTMLDivElement>()

  getSnapshotBeforeUpdate(previous: Readonly<typeof this.props>) {
    const list = this.list.current
    if (!list || previous.logs === this.props.logs) return null
    const scroller = list.closest<HTMLElement>('[data-evidence-scroll]')
    if ((scroller?.scrollTop ?? window.scrollY) <= 0) return null
    const viewport = scroller?.getBoundingClientRect()
    const anchors: Anchor[] = []
    for (const element of list.querySelectorAll<HTMLElement>('button[aria-expanded], [data-evidence-anchor]')) {
      const { top, bottom, height } = element.getBoundingClientRect()
      if (height > 0 && bottom > (viewport?.top ?? 0) && top < (viewport?.bottom ?? window.innerHeight)) {
        anchors.push({ element, top })
      }
    }
    return { scroller, anchors }
  }

  componentDidUpdate(_previous: Readonly<typeof this.props>, _state: unknown, snapshot: {
    scroller: HTMLElement | null
    anchors: Anchor[]
  } | null) {
    const anchor = snapshot?.anchors.find(({ element }) => element.isConnected && element.getClientRects().length > 0)
    if (!anchor) return
    const delta = anchor.element.getBoundingClientRect().top - anchor.top
    if (snapshot?.scroller) snapshot.scroller.scrollTop += delta
    else window.scrollBy(0, delta)
  }

  render() {
    return <div ref={this.list} className="space-y-3 [overflow-anchor:none]">{this.props.children}</div>
  }
}

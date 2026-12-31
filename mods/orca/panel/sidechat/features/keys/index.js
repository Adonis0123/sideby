import { isCloseKey, isDraft } from '../../rules.js'

export default function keys(side) {
  document.addEventListener(
    'keydown',
    (ev) => {
      if (!side.now.shown || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return
      const at = ev.target
      if (at !== document.body && !side.shell.node.contains(at)) return
      if (!isCloseKey(ev)) return
      const sub = side.state.subject()
      // WHY: as the × of the tab in front: none is shown on an error, or on the one side chat that was not asked yet.
      if (!sub || side.now.trouble || (sub.tabs.length === 1 && isDraft(sub.on))) return
      if (side.now.open || at.getAttribute?.('aria-expanded') === 'true') return
      ev.preventDefault()
      ev.stopPropagation()
      if (!ev.repeat) side.places.close(sub.on)
    },
    true,
  )
}

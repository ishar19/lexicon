export const uid = (p = '') =>
  p + (crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14))

export const cx = (...a: any[]) => a.filter(Boolean).join(' ')

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function fmtBytes(n: number) {
  if (!n) return '—'
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${u[i]}`
}

export function fmtDate(t?: number) {
  if (!t) return '—'
  const d = new Date(t)
  const now = Date.now()
  const diff = now - t
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

export function fmtDuration(sec = 0) {
  if (sec < 60) return `${Math.round(sec)}s`
  const m = Math.floor(sec / 60)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

export function debounce<T extends (...a: any[]) => void>(fn: T, ms = 250) {
  let t: any
  return (...a: Parameters<T>) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) }
}

export function throttle<T extends (...a: any[]) => void>(fn: T, ms = 100) {
  let last = 0, pend: any = null
  return (...a: Parameters<T>) => {
    const now = performance.now()
    if (now - last >= ms) { last = now; fn(...a) }
    else { clearTimeout(pend); pend = setTimeout(() => { last = performance.now(); fn(...a) }, ms - (now - last)) }
  }
}

/**
 * Scroll a container to `top`. Browsers can silently ignore
 * scrollTo({behavior:'smooth'}) on nested scrollers (and with reduced-motion
 * settings), so the animation is done by hand and always lands exactly.
 */
/**
 * Distance from the top of a scroll container's content to an element inside it.
 * offsetTop is relative to the nearest positioned ancestor, which inside the
 * reader is not the scroller, so measure it properly.
 */
export function offsetWithin(el: HTMLElement, container: HTMLElement) {
  return el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
}

/**
 * Scroll to a target that may still be moving. Documents settle after the first
 * paint — canvases resolve, images load, fonts swap — so a jump made a moment
 * after opening would otherwise land in the wrong place. The target is
 * recomputed a few times and corrected if it drifted.
 */
export function scrollToSettling(
  container: HTMLElement,
  compute: () => number | null,
  smooth = true,
  delays = [0, 160, 450, 950],
) {
  let cancelled = false
  const timers = delays.map((d, i) => setTimeout(() => {
    if (cancelled) return
    const target = compute()
    if (target == null) return
    if (i === 0) scrollTo(container, target, smooth)
    else if (Math.abs(container.scrollTop - target) > 8) scrollTo(container, target, false)
  }, d))
  return () => { cancelled = true; timers.forEach(clearTimeout) }
}

const scrollAnims = new WeakMap<Element, number>()
export function scrollTo(el: HTMLElement, top: number, smooth = true) {
  const prev = scrollAnims.get(el)
  if (prev) cancelAnimationFrame(prev)
  const target = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight))
  const from = el.scrollTop
  const dist = target - from
  if (!smooth || Math.abs(dist) < 2) { el.scrollTop = target; return }
  const dur = Math.min(560, Math.max(180, Math.abs(dist) * 0.5))
  const t0 = performance.now()
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const step = () => {
    const p = Math.min(1, (performance.now() - t0) / dur)
    el.scrollTop = from + dist * ease(p)
    if (p < 1) scrollAnims.set(el, requestAnimationFrame(step))
    else scrollAnims.delete(el)
  }
  scrollAnims.set(el, requestAnimationFrame(step))
}

export const download = (name: string, content: string | Blob, mime = 'text/plain') => {
  const blob = typeof content === 'string' ? new Blob([content], { type: mime + ';charset=utf-8' }) : content
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export const copy = async (text: string) => {
  try { await navigator.clipboard.writeText(text); return true } catch {
    const ta = document.createElement('textarea')
    ta.value = text; document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy'); ta.remove(); return ok
  }
}

export const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)

export const squish = (s: string) => (s || '').replace(/\s+/g, ' ').trim()

export const truncate = (s: string, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** deterministic pleasant color from a string, used for generated covers */
export function hashColor(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  const hue = Math.abs(h) % 360
  return {
    a: `hsl(${hue} 42% 32%)`,
    b: `hsl(${(hue + 38) % 360} 48% 18%)`,
  }
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')
export const modKey = isMac ? '⌘' : 'Ctrl'
export const hasMod = (e: KeyboardEvent | React.KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey)

export function sortBy<T>(arr: T[], key: (t: T) => any, dir: 1 | -1 = 1) {
  return [...arr].sort((a, b) => {
    const ka = key(a), kb = key(b)
    if (ka == null && kb == null) return 0
    if (ka == null) return 1
    if (kb == null) return -1
    return ka < kb ? -dir : ka > kb ? dir : 0
  })
}

export function groupBy<T>(arr: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>()
  for (const it of arr) {
    const k = key(it)
    if (!m.has(k)) m.set(k, [])
    m.get(k)!.push(it)
  }
  return m
}

/** blob -> dataURL */
export const blobToDataUrl = (b: Blob): Promise<string> =>
  new Promise((res, rej) => {
    const fr = new FileReader()
    fr.onload = () => res(fr.result as string)
    fr.onerror = rej
    fr.readAsDataURL(b)
  })

export const readText = (f: Blob): Promise<string> =>
  new Promise((res, rej) => {
    const fr = new FileReader()
    fr.onload = () => res(String(fr.result))
    fr.onerror = rej
    fr.readAsText(f)
  })

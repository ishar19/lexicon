/** Read-aloud built on the Web Speech API, with sentence-level callbacks. */

export interface SpeakOpts {
  rate?: number
  pitch?: number
  voice?: string
  onSentence?: (index: number, text: string) => void
  onDone?: () => void
}

class Speaker {
  private queue: string[] = []
  private i = 0
  private opts: SpeakOpts = {}
  speaking = false
  paused = false

  get supported() { return typeof speechSynthesis !== 'undefined' }

  voices() {
    try { return speechSynthesis.getVoices() } catch { return [] }
  }

  speak(chunks: string[], opts: SpeakOpts = {}) {
    if (!this.supported) return
    this.stop()
    this.queue = chunks.filter((c) => c.trim().length)
    this.opts = opts
    this.i = 0
    this.speaking = true
    this.next()
  }

  private next() {
    if (this.i >= this.queue.length) { this.speaking = false; this.opts.onDone?.(); return }
    const text = this.queue[this.i]
    const u = new SpeechSynthesisUtterance(text)
    u.rate = this.opts.rate ?? 1
    u.pitch = this.opts.pitch ?? 1
    const v = this.voices().find((x) => x.name === this.opts.voice)
    if (v) u.voice = v
    u.onstart = () => this.opts.onSentence?.(this.i, text)
    u.onend = () => { this.i++; if (this.speaking) this.next() }
    u.onerror = () => { this.i++; if (this.speaking) this.next() }
    speechSynthesis.speak(u)
  }

  pause() { if (this.supported && this.speaking) { speechSynthesis.pause(); this.paused = true } }
  resume() { if (this.supported) { speechSynthesis.resume(); this.paused = false } }
  stop() {
    if (!this.supported) return
    this.speaking = false
    this.paused = false
    try { speechSynthesis.cancel() } catch { /* noop */ }
  }
  skip() { if (this.supported) speechSynthesis.cancel() }
}

export const speaker = new Speaker()

/** Split text into speakable sentences, keeping them a reasonable length. */
export function sentences(text: string, max = 300): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const parts = clean.match(/[^.!?…]+[.!?…]+["'”’)]*|\S[^.!?…]*$/g) || [clean]
  const out: string[] = []
  for (const p of parts) {
    if (p.length <= max) { out.push(p.trim()); continue }
    let rest = p.trim()
    while (rest.length > max) {
      let cut = rest.lastIndexOf(',', max)
      if (cut < max * 0.5) cut = rest.lastIndexOf(' ', max)
      if (cut <= 0) cut = max
      out.push(rest.slice(0, cut + 1).trim())
      rest = rest.slice(cut + 1)
    }
    if (rest.trim()) out.push(rest.trim())
  }
  return out
}

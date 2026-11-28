import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

// pdf.js 4.x uses Promise.withResolvers (Chrome 119+/Safari 17.4+)
if (typeof (Promise as any).withResolvers !== 'function') {
  ;(Promise as any).withResolvers = function withResolvers() {
    let resolve!: (v?: any) => void
    let reject!: (e?: any) => void
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
}

// keep the browser from hijacking the reader's own shortcuts / drops
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

createRoot(document.getElementById('root')!).render(<App />)

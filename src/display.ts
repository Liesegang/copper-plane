import { network, traces, type Branch } from './flow.ts'
import { Cu, Void, type Solution } from './solver.ts'
import type { Model, Point } from './model.ts'

export const units = { J: 'A/mm²', K: 'A/mm', V: 'mV', I: 'mA' }
export type Mode = keyof typeof units
export type Scale = { min: number; max: number }
export type View = { min: number; max: number; mode: Mode; branches: Branch[]; factor: number }
export type Layout = { width: number; height: number; scale: number; left: number; top: number }

export function range(m: Model, s: Solution, mode: Mode): View {
  if (mode === 'I') return { ...network(s), min: 0, mode, factor: 1 }
  const factor = mode === 'J' ? 1000 / m.thickness : mode === 'V' ? 1000 : 1
  const end = (mode === 'V' ? s.voltage : s.peak) * factor
  return { min: Math.min(0, end), max: Math.max(0, end), mode, factor, branches: [] }
}

export function format(x: number, precision = 3) {
  if (!x) return '0'
  if (Math.abs(x) < 0.001 || Math.abs(x) >= 10000) return x.toExponential(precision - 1)
  return String(Number(x.toPrecision(precision)))
}

// Same lookup table and transform for the field, branch colours and legend.
const stops = [0x111e4a, 0x163e91, 0x1366b9, 0x0095c0, 0x13b7a9, 0x8ed47b, 0xfad65d, 0xff833d, 0xf54238]
const palette = Array.from({ length: 256 }, (_, k) => {
  const u = k * (stops.length - 1) / 255, i = Math.min(stops.length - 2, Math.floor(u))
  return [16, 8, 0].map(shift => Math.round(((stops[i] >> shift) & 255) * (1 - u + i) + ((stops[i + 1] >> shift) & 255) * (u - i)))
})
export const gradient = `linear-gradient(to right, ${stops.map(v => '#' + v.toString(16).padStart(6, '0')).join(',')})`
export function tick(v: View, f: number) {
  return v.min + (v.max - v.min) * (v.mode === 'V' ? f : f ** 2)
}
function color(v: View, value: number) {
  const u = v.max === v.min ? 0 : Math.max(0, Math.min(1, (value - v.min) / (v.max - v.min)))
  return palette[Math.round(255 * (v.mode === 'V' ? u : Math.sqrt(u)))]
}

function arrow(c: CanvasRenderingContext2D, x: number, y: number, angle: number, r: number) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.beginPath()
  c.moveTo(r, 0)
  c.lineTo(-r * 0.85, -r * 0.7)
  c.lineTo(-r * 0.45, 0)
  c.lineTo(-r * 0.85, r * 0.7)
  c.closePath()
  c.fill()
  c.restore()
}

function drawFlow(c: CanvasRenderingContext2D, m: Model, s: Solution, scale: number) {
  const size = Math.min(m.width, m.height) * scale
  const paths = traces(m, s, Math.max(9, Math.min(29, 2 * Math.round(size / 38) + 1)))
  c.lineJoin = 'round'
  c.fillStyle = '#fff'
  c.shadowColor = '#051838aa'
  c.shadowBlur = 3
  for (const path of paths) {
    c.beginPath()
    let length = 0
    for (let j = 0; j < path.length; j++) {
      const p = path[j]
      c.lineTo(p.x * scale, p.y * scale)
      if (j) length += Math.hypot(p.x - path[j - 1].x, p.y - path[j - 1].y)
    }
    c.lineWidth = size < 300 ? 1 : 1.35
    c.strokeStyle = 'rgba(244,253,255,.79)'
    c.stroke()
    let travelled = 0
    const count = length * scale > 340 ? 3 : 1
    let placed = 0
    for (let j = 1; j < path.length && placed < count; j++) {
      const next = length * (placed + 1) / (count + 1)
      const p = path[j - 1], q = path[j], dx = q.x - p.x, dy = q.y - p.y
      const d = Math.hypot(dx, dy)
      if (d && travelled + d >= next) {
        const f = (next - travelled) / d
        arrow(c, (p.x + f * dx) * scale, (p.y + f * dy) * scale, Math.atan2(dy, dx), size < 300 ? 3.5 : 5)
        placed++
      }
      travelled += d
    }
  }
}

function drawNetwork(c: CanvasRenderingContext2D, v: View, scale: number) {
  for (const { from: p, to: q, ma } of v.branches) {
    const x = p.x * scale, y = p.y * scale, dx = (q.x - p.x) * scale, dy = (q.y - p.y) * scale
    const intensity = v.max ? Math.sqrt(Math.min(1, Math.abs(ma) / v.max)) : 0
    c.strokeStyle = intensity < 0.04 ? '#394964' : `rgb(${color(v, Math.abs(ma)).join(',')})`
    c.lineWidth = 1 + 4 * intensity
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx, y + dy); c.stroke()
    c.fillStyle = '#b4c1d3'
    for (const pt of [p, q]) {
      c.beginPath(); c.arc(pt.x * scale, pt.y * scale, 2.2, 0, Math.PI * 2); c.fill()
    }
    if (intensity > 0.05) {
      c.fillStyle = '#fff'
      arrow(c, x + dx / 2, y + dy / 2, Math.atan2(dy, dx) + (ma < 0 ? Math.PI : 0), Math.min(4, (dx + dy) / 4))
    }
  }
}

function heatmap(s: Solution, v: View) {
  const canvas = document.createElement('canvas')
  canvas.width = s.nx; canvas.height = s.ny
  const c = canvas.getContext('2d')!
  const img = c.createImageData(s.nx, s.ny)
  const field = v.mode === 'V' ? s.potential : s.density
  for (let i = 0; i < s.kind.length; i++) {
    if (s.kind[i] >= Void) continue
    const rgb = v.mode !== 'V' && s.kind[i] !== Cu ? [17, 25, 38] : color(v, field[i] * v.factor)
    img.data.set(rgb, i * 4)
    img.data[i * 4 + 3] = 255
  }
  c.putImageData(img, 0, 0)
  return canvas
}

function rulers(c: CanvasRenderingContext2D, m: Model, scale: number) {
  c.fillStyle = '#a1afc4'; c.strokeStyle = '#65758c'; c.lineWidth = 1
  c.font = '11px ui-monospace, Menlo, monospace'
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find(n => n * scale >= 38) ?? 500
  for (const vertical of [false, true]) {
    const span = vertical ? m.height : m.width
    c.textBaseline = vertical ? 'middle' : 'bottom'
    c.textAlign = vertical ? 'right' : 'center'
    for (let i = 0; i <= span; i += step / 5) {
      const major = Math.abs(i / step - Math.round(i / step)) < 1e-6
      const t = i * scale, length = major ? 6 : 3
      c.beginPath()
      c.moveTo(vertical ? -2 : t, vertical ? t : -2)
      c.lineTo(vertical ? -2 - length : t, vertical ? t : -2 - length)
      c.stroke()
      if (major) c.fillText(String(Math.round(i)), vertical ? -11 : t, vertical ? t : -10)
    }
  }
  c.fillText('mm', -11, -16)
}

export function draw(canvas: HTMLCanvasElement, l: Layout, m: Model, showLines: boolean, s?: Solution, v?: View) {
  const dpr = window.devicePixelRatio || 1
  canvas.width = Math.round(l.width * dpr); canvas.height = Math.round(l.height * dpr)
  const c = canvas.getContext('2d')!
  const { scale } = l, w = m.width * scale, h = m.height * scale
  c.scale(dpr, dpr); c.translate(l.left, l.top)
  rulers(c, m, scale)
  c.fillStyle = '#111c2a'; c.fillRect(0, 0, w, h)
  if (s && v) {
    c.save()
    c.beginPath(); c.rect(0, 0, w, h)
    const cut = s.cut
    if (cut) c.rect(cut.x0 * s.dx * scale, cut.y0 * s.dy * scale, (cut.x1 - cut.x0) * s.dx * scale, (cut.y1 - cut.y0) * s.dy * scale)
    c.clip('evenodd')
    if (v.mode === 'I') drawNetwork(c, v, scale)
    else c.drawImage(heatmap(s, v), 0, 0, w, h)
    if (showLines && v.mode !== 'I' && m.current) drawFlow(c, m, s, scale)
    c.restore()
  }
  c.strokeStyle = '#8da5c6'; c.lineWidth = 1
  c.strokeRect(0, 0, w, h)
  if (m.slot) {
    const cut = s?.cut
    const x = cut ? cut.x0 * s.dx : m.slot.x, y = cut ? cut.y0 * s.dy : m.slot.y
    const sw = cut ? (cut.x1 - cut.x0) * s.dx : m.slot.width, sh = cut ? (cut.y1 - cut.y0) * s.dy : m.slot.height
    c.fillStyle = '#090d14'; c.fillRect(x * scale, y * scale, sw * scale, sh * scale)
    c.strokeRect(x * scale, y * scale, sw * scale, sh * scale)
  }
}

export function nearestBranch(branches: Branch[], p: Point) {
  let best: Branch | undefined, distance = Infinity
  for (const b of branches) {
    const d = Math.hypot(p.x - (b.from.x + b.to.x) / 2, p.y - (b.from.y + b.to.y) / 2)
    if (d < distance) { distance = d; best = b }
  }
  return best
}

import { Crosshair, Move, TriangleAlert } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { draw, format, nearestBranch, type Layout, type View } from './display.ts'
import { Cu, Floating, Void, type Solution } from './solver.ts'
import type { Model, Point } from './model.ts'

function Probe({ p, s, m, view }: { p: Point; s: Solution; m: Model; view: View }) {
  const i = Math.min(s.nx - 1, Math.floor(p.x / s.dx)) + s.nx * Math.min(s.ny - 1, Math.floor(p.y / s.dy))
  const k = s.kind[i], b = view.mode === 'I' ? nearestBranch(view.branches, p) : null
  return <><Crosshair size={15}/><span>{p.x.toFixed(1)}, {p.y.toFixed(1)} mm</span>
    {k === Void ? '絶縁スリット' : k === Floating ? '孤立銅箔：電位不定' : <>
      <span>V <b>{format(s.potential[i] * 1000, 4)}</b> mV</span>
      {b ? <span>近傍の枝 {b.from.x === b.to.x ? b.ma < 0 ? '↑' : '↓' : b.ma < 0 ? '←' : '→'} <b>{format(Math.abs(b.ma))}</b> mA</span>
        : k !== Cu ? `等電位端子 ${k}` : <>
          <span>J <b>{format(s.density[i] * 1000 / m.thickness)}</b> A/mm²</span>
          <span>K <b>{format(s.density[i])}</b> A/mm</span>
        </>}
    </>}
  </>
}

type Contact = 'a' | 'b'
type PlotProps = {
  model: Model; update: (m: Model) => void; data?: Solution; view?: View; lines: boolean; error?: string
}
export function Plot({ model: m, update, data, view, lines, error }: PlotProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [point, setPoint] = useState<Point | null>(null)
  const [layout, setLayout] = useState<Layout>()
  const drag = useRef<{ key: Contact; pointer: number; start: Point; orig: Point } | null>(null)
  const validSize = m.width >= 5 && m.width <= 500 && m.height >= 5 && m.height <= 500
  useLayoutEffect(() => {
    const el = canvas.current!
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      const space = width < 540 ? 54 : 78
      const scale = Math.min((width - space) / m.width, (height - 54) / m.height)
      setLayout({ width, height, scale, left: (width - m.width * scale) / 2 + 11, top: (height - m.height * scale) / 2 + 7 })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener('resize', measure)
    measure()
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [m.width, m.height])
  useLayoutEffect(() => {
    if (validSize && layout && layout.scale > 0) draw(canvas.current!, layout, m, lines, data, view)
  }, [m, validSize, layout, data, view, lines])
  function coords(e: PointerEvent) {
    const box = canvas.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left - layout!.left) / layout!.scale, y: (e.clientY - box.top - layout!.top) / layout!.scale }
  }
  function inside(p: Point) { return p.x >= 0 && p.y >= 0 && p.x <= m.width && p.y <= m.height }
  function probe(e: PointerEvent) {
    if (!layout || drag.current) return
    const p = coords(e)
    setPoint(inside(p) ? p : null)
  }
  function move(key: Contact, x: number, y: number) {
    const r = m.diameter / 2
    const clip = (v: number, length: number) => Math.min(length - r, Math.max(r, Math.round(v * 10) / 10))
    const next = { x: clip(x, m.width), y: clip(y, m.height) }
    if (next.x !== m[key].x || next.y !== m[key].y) update({ ...m, [key]: next })
  }
  function keyboard(e: KeyboardEvent, key: Contact) {
    if (!e.key.startsWith('Arrow')) return
    e.preventDefault()
    const by = e.shiftKey ? 1 : 0.1
    move(key, m[key].x + (e.key === 'ArrowLeft' ? -by : e.key === 'ArrowRight' ? by : 0),
      m[key].y + (e.key === 'ArrowUp' ? -by : e.key === 'ArrowDown' ? by : 0))
  }
  const active = point && inside(point) && view && data
  return <>
    <div className="stage" style={{ '--ratio': validSize ? m.height / m.width : 0.625 } as React.CSSProperties}>
      <canvas ref={canvas} aria-label="銅箔上の電流分布。左上が原点、右向きが X、下向きが Y。" style={{ visibility: validSize ? 'visible' : 'hidden' }}
        onPointerMove={probe} onPointerDown={probe} onPointerLeave={e => { if (e.pointerType === 'mouse') setPoint(null) }} />
      {layout && validSize && (['a', 'b'] as const).map((key, k) => {
        const p = m[key]
        if (!inside(p) || !(m.diameter > 0 && m.diameter <= Math.min(m.width, m.height))) return null
        const d = m.diameter * layout.scale
        return <button key={key} className={'contact ' + key} aria-label={`端子${k + 1}を移動`} title={`端子${k + 1}：ドラッグ / 矢印キーで移動`}
          style={{ left: layout.left + p.x * layout.scale, top: layout.top + p.y * layout.scale, width: Math.max(44, d), height: Math.max(44, d) }}
          onKeyDown={e => keyboard(e, key)} onPointerDown={e => {
            if (e.button !== 0 || drag.current) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { key, pointer: e.pointerId, start: coords(e), orig: p }
            setPoint(null)
          }} onPointerMove={e => {
            const a = drag.current
            if (!a || a.pointer !== e.pointerId) { probe(e); return }
            const q = coords(e)
            move(a.key, a.orig.x + q.x - a.start.x, a.orig.y + q.y - a.start.y)
          }} onLostPointerCapture={e => { if (drag.current?.pointer === e.pointerId) drag.current = null }}>
          <span style={{ width: Math.max(21, d), height: Math.max(21, d) }}>{k + 1}</span>
        </button>
      })}
      {layout && active && point && <i className="cursor" style={{ left: layout.left + point.x * layout.scale, top: layout.top + point.y * layout.scale }}/>}
      {error && <div className="error" role="alert"><TriangleAlert size={18}/>{error}</div>}
    </div>
    <div className="probe">{active && point ? <Probe p={point} s={data} m={m} view={view}/> : <><Move size={15}/><span>端子をドラッグで移動</span><Crosshair size={15}/><span>銅箔上を指して局所値を表示</span></>}</div>
  </>
}

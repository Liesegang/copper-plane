import { CircleDot, Layers, SlidersHorizontal, SplitSquareVertical, Zap } from 'lucide-react'
import { useRef } from 'react'
import { grid, type Model, type Slot } from './model.ts'
import { format } from './display.ts'

type FieldProps = {
  label: string; name?: string; unit?: string; value: number
  change: (value: number) => void; step?: number
}
function Field({ label, name = label, unit = 'mm', value, change, step = 1 }: FieldProps) {
  return <label className="field"><span>{label}</span>
    <span className="entry"><input type="number" aria-label={name} step={step}
      value={Number.isFinite(value) ? value : ''} onChange={e => change(e.currentTarget.valueAsNumber)} />
      {unit && <span>{unit}</span>}
    </span>
  </label>
}

export function Controls({ model: m, update }: { model: Model; update: (m: Model) => void }) {
  const previousSize = useRef({ width: m.width, height: m.height })
  const lastSlot = useRef<Slot | null>(null)
  const { dx, dy } = grid(m)
  function resize(dim: 'width' | 'height', value: number) {
    if (!(value >= 5 && value <= 500)) { update({ ...m, [dim]: value }); return }
    const axis = dim === 'width' ? 'x' : 'y'
    const ratio = value / previousSize.current[dim]
    previousSize.current[dim] = value
    const scaled = (n: number) => Number((n * ratio).toFixed(5))
    const slot = m.slot ?? lastSlot.current
    if (slot) lastSlot.current = { ...slot, [axis]: scaled(slot[axis]), [dim]: scaled(slot[dim]) }
    update({ ...m, [dim]: value, slot: m.slot ? lastSlot.current : null,
      a: { ...m.a, [axis]: scaled(m.a[axis]) }, b: { ...m.b, [axis]: scaled(m.b[axis]) } })
  }
  function toggleSlot() {
    if (m.slot) lastSlot.current = m.slot
    const slot = lastSlot.current ?? { x: m.width * 0.475, y: 0, width: m.width / 20, height: Number((m.height * 0.7).toFixed(3)) }
    update({ ...m, slot: m.slot ? null : slot })
  }
  const slot = m.slot
  return <aside className="controls panel" aria-label="解析条件">
    <div className="control-title"><SlidersHorizontal size={17}/><h2>解析条件</h2></div>
    <section>
      <h3><Layers/>銅箔</h3>
      <div className="pair">
        <Field label="幅" value={m.width} change={v => resize('width', v)} />
        <Field label="高さ" value={m.height} change={v => resize('height', v)} />
        <Field label="銅厚" unit="µm" value={m.thickness} change={v => update({ ...m, thickness: v })} />
        <Field label="温度" unit="°C" value={m.temperature} change={v => update({ ...m, temperature: v })} />
      </div>
    </section>
    <section>
      <h3><Zap/>印加電流</h3>
      <div className="current">
        <input aria-label="電流スライダー" type="range" min="-5" max="5" step="0.05" value={m.current || 0}
          onChange={e => update({ ...m, current: e.currentTarget.valueAsNumber })} />
        <Field label="" name="電流" value={m.current} step={0.1} unit="A" change={v => update({ ...m, current: v })}/>
      </div>
      <p className="hint">正：① → ②　負：② → ①　② は 0 V</p>
    </section>
    <section>
      <h3><CircleDot/>端子位置 <small>左上原点 · mm</small></h3>
      {(['a', 'b'] as const).map((id, k) => <div className="coord" key={id}>
        <span className={'id ' + id}>{k + 1}</span>
        {(['x', 'y'] as const).map(d => <Field key={d} label={d.toUpperCase()} name={`端子${k + 1} ${d.toUpperCase()}`} unit="" step={0.1}
          value={m[id][d]} change={v => update({ ...m, [id]: { ...m[id], [d]: v } })} />)}
      </div>)}
      <div className="line"><Field label="端子径（共通）" value={m.diameter} step={0.5} change={v => update({ ...m, diameter: v })} /></div>
    </section>
    <section>
      <h3><SplitSquareVertical/>絶縁スリット
        <button className="switch" role="switch" aria-label="絶縁スリット" aria-checked={!!slot} onClick={toggleSlot}><i/></button>
      </h3>
      {slot && <div className="pair slot">
        {(['x', 'y', 'width', 'height'] as const).map((d, i) => {
          const label = ['左端 X', '上端 Y', '溝幅', '溝高さ'][i]
          return <Field key={d} label={label} value={slot[d]} step={0.5} change={v => update({ ...m, slot: { ...slot, [d]: v } })}/>
        })}
      </div>}
    </section>
    <section>
      <label className="resolution">格子解像度
        <select value={m.resolution} onChange={e => update({ ...m, resolution: Number(e.target.value) })}>
          <option value={80}>粗い · 80</option><option value={160}>標準 · 160</option>
          <option value={240}>精細 · 240</option><option value={320}>高精細 · 320</option>
        </select>
      </label>
      {dx > 0 && dy > 0 && <p className="hint">1 セル：{format(dx)} × {format(dy)} mm</p>}
    </section>
  </aside>
}

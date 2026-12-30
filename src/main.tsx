import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowRightLeft, CircuitBoard, Flame, Grid3X3, Lock, LockOpen, RotateCcw, Waves, Zap } from 'lucide-react'
import { initial, resistivity, type Model } from './model.ts'
import { useSolution } from './useSolution.ts'
import { format, gradient, range, tick, units, type Mode, type Scale, type View } from './display.ts'
import { Plot } from './Plot.tsx'
import { Controls } from './Controls.tsx'
import './style.css'

function Legend({ mode, view, locked, clipped, toggle, density }: {
  mode: Mode; view?: View; locked: boolean; clipped: boolean; toggle: () => void; density: (m: 'J' | 'K') => void
}) {
  const isDensity = mode === 'J' || mode === 'K'
  return <div className="legend">
    <div className="quantity">
      {isDensity ? <select aria-label="電流密度の種類" value={mode} onChange={e => density(e.target.value as 'J' | 'K')}>
        <option value="J">体積 J</option><option value="K">面 K</option>
      </select> : mode === 'V' ? '電位 V' : '枝電流 |I|'}
      <span>{units[mode]}</span>
    </div>
    <div className="scale">
      <div style={{ background: view && view.max > view.min ? gradient : '#26374f' }}/>
      <div className="ticks">{[0, 0.25, 0.5, 0.75, 1].map(f => <span key={f} style={{ left: `${f * 100}%` }}>{view ? format(tick(view, f)) : '—'}</span>)}</div>
    </div>
    <button className={'lock' + (clipped ? ' clipped' : '')} disabled={!locked && (!view || view.max === view.min)} aria-pressed={locked}
      onClick={toggle} title={locked ? '自動レンジに戻す' : '今の表示範囲を固定して比較'}>
      {locked ? <Lock/> : <LockOpen/>}{locked ? '固定中' : '自動'}
    </button>
    {clipped && <p className="warn">固定範囲外の値は端の色で表示しています。</p>}
  </div>
}

function App() {
  const [model, update] = useState<Model>(initial)
  const [mode, setMode] = useState<Mode>('J')
  const [density, setDensity] = useState<'J' | 'K'>('J')
  const [lines, setLines] = useState(true)
  const [locked, lock] = useState<Scale>()
  const [epoch, resetFields] = useState(0)
  const result = useSolution(model), data = result?.data
  const auto = useMemo(() => data && range(model, data, mode), [model, data, mode])
  const view = useMemo(() => locked && auto ? { ...auto, ...locked } : auto, [auto, locked])
  const clipped = !!(locked && auto && (auto.min < locked.min || auto.max > locked.max))
  function select(next: Mode) {
    if (next === mode) return
    setMode(next)
    if (next === 'J' || next === 'K') setDensity(next)
    lock(undefined)
  }
  function reset() {
    resetFields(e => e + 1)
    update(initial); setMode('J'); setDensity('J'); setLines(true); lock(undefined)
  }
  const readings = [
    { label: '実効抵抗', value: data && data.resistance * 1000, unit: 'mΩ', icon: ArrowRightLeft },
    { label: '電圧降下', value: data && Math.abs(data.voltage) * 1000, unit: 'mV', icon: Zap },
    { label: 'ジュール損失', value: data && data.loss * 1000, unit: 'mW', icon: Flame },
    { label: '最大電流密度 J', value: data && data.peak * 1000 / model.thickness, unit: 'A/mm²', icon: Activity },
  ]
  return <>
    <header><div className="bar wrap">
      <h1><CircuitBoard aria-hidden="true"/>Copper Plane</h1><span className="subtitle">銅箔電流シミュレータ</span>
      <div className={'status ' + (data ? 'ok' : result ? 'bad' : '')} role="status" title={data && `PCG ${data.iterations} 回 · 残差 ${data.residual.toExponential(2)}`}>
        <i/>{data ? '収束' : result ? '解析不可' : '計算中'}{data && <span>{data.nx} × {data.ny}</span>}
      </div>
      <button className="reset" onClick={reset}><RotateCcw/>初期化</button>
    </div></header>
    <main className="wrap workspace">
      <div className="visuals">
        <section className="viewer panel" aria-label="分布図">
          <div className="toolbar">
            <div role="group" aria-label="表示モード" className="tabs">
              {([{ id: density, label: '電流密度', icon: Activity }, { id: 'V', label: '電位', icon: Zap }, { id: 'I', label: '抵抗網', icon: Grid3X3 }] as const).map(({ id, label, icon: Icon }) =>
                <button key={label} aria-pressed={mode === id} onClick={() => select(id)}><Icon/>{label}</button>)}
            </div>
            <button className="flow" aria-pressed={lines && mode !== 'I'} disabled={mode === 'I'} onClick={() => setLines(!lines)}>
              <Waves/>流線<i className="toggle"/>
            </button>
          </div>
          <Plot key={epoch} model={model} update={update} data={data} view={view} lines={lines} error={result?.error}/>
          <Legend mode={mode} view={view} locked={!!locked} clipped={clipped} density={select}
            toggle={() => lock(locked || !auto ? undefined : { min: auto.min, max: auto.max })}/>
          {mode === 'I' && <p className="note">格子をブロック化し、隣接境界を横切る枝電流を合算。矢印は正味の向き、色と太さは大きさです。</p>}
          {data && !model.current && <p className="note">電流は 0 A です。電位と損失はゼロ、抵抗は単位電圧の解から算出します。</p>}
        </section>
        <dl className="meters panel" aria-label="計算結果">
          {readings.map(({ label, value, unit, icon: Icon }) => <div key={label}>
            <dt><Icon/>{label}</dt><dd>{value === undefined ? '—' : format(value, 4)} <small>{unit}</small></dd>
          </div>)}
        </dl>
      </div>
      <Controls key={epoch} model={model} update={update}/>
      <footer>
        <span>2D 定常直流 · 有限体積法</span>
        <span>端子外のセル中心で J = K / t。密度・枝電流の色は平方根目盛、電位は線形です。</span>
        <details><summary>解析条件と精度</summary>
          <p>一様厚の銅箔、外周と溝は絶縁、円形端子は等電位です。厚さ方向・接触抵抗・発熱による温度変化・高周波のリターン経路や表皮効果は扱いません。</p>
          <p>ρ = 1.724 × 10⁻⁸ [1 + 0.00393 (T − 20)] Ω·m。現在の抵抗率：{data ? format(resistivity(model.temperature) * 1e9, 5) : '—'} nΩ·m。端子①の電位：{data ? format(data.voltage * 1000, 5) : '—'} mV、② は 0 V。</p>
          <p>端子はセル中心、溝は直近の格子辺に離散化します。図の端子番号は操作用に拡大する場合があります。特に端子周辺・溝の角の最大値や狭い隙間は格子に依存します。解像度を変えて比較してください。</p>
          <p>端子を矢印キーで 0.1 mm、Shift 併用で 1 mm 移動。外形変更時は端子中心と溝を比例移動します。色レンジは「自動」を押すと固定、表示量を替えると解除されます。</p>
          {data && <p>IC(0) 前処理付き共役勾配法：{data.iterations} 回、正規化した方程式の残差ノルム {data.residual.toExponential(2)}（許容 10⁻¹⁰）。</p>}
        </details>
      </footer>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)

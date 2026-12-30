import { grid, resistivity, validate, type Model } from './model.ts'
import { potential } from './linear.ts'

export const Cu = 0, A = 1, B = 2, Void = 3, Floating = 4

function geometry(m: Model, edge: boolean) {
  const { nx, ny, dx, dy } = grid(m)
  const n = nx * ny
  const kind = new Uint8Array(n)
  const s = m.slot
  const cut = s && {
    x0: Math.round(s.x / dx), x1: Math.round((s.x + s.width) / dx),
    y0: Math.round(s.y / dy), y1: Math.round((s.y + s.height) / dy),
  }
  if (cut && (cut.x0 === cut.x1 || cut.y0 === cut.y1)) throw new Error('スリットが格子より細すぎます。解像度を上げてください。')
  if (!edge) {
    const r2 = (m.diameter / 2) ** 2
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const px = (x + 0.5) * dx, py = (y + 0.5) * dy
      const i = x + nx * y
      if (cut && x >= cut.x0 && x < cut.x1 && y >= cut.y0 && y < cut.y1) kind[i] = Void
      else if ((px - m.a.x) ** 2 + (py - m.a.y) ** 2 <= r2) kind[i] = A
      else if ((px - m.b.x) ** 2 + (py - m.b.y) ** 2 <= r2) kind[i] = B
    }
    if (cut && (cut.x1 - cut.x0 === nx || cut.y1 - cut.y0 === ny)) {
      // A through cut may also leave a floating island with no reference potential.
      const vertical = cut.y1 - cut.y0 === ny
      const left = (i: number) => vertical ? i % nx < cut.x0 : i < nx * cut.y0
      const side = left(kind.indexOf(A))
      if (side !== left(kind.indexOf(B))) throw new Error('断線：格子上で電流経路がありません。スリットまたは解像度を変更してください。')
      for (let i = 0; i < n; i++) if (kind[i] !== Void && left(i) !== side) kind[i] = Floating
    }
  }
  return { nx, ny, dx, dy, kind, cut }
}

// Coordinates in mm; conductances below are in units of sheet conductance.
// Optional boundary electrodes are on the outer faces, half a cell from the centres.
export function solve(m: Model, { edge = false, limit = 2400 } = {}): Solution {
  const issue = validate(m, edge)
  if (issue) throw new Error(issue)
  const mesh = geometry(m, edge)
  const { nx, ny, dx, dy, kind } = mesh
  const n = nx * ny, gx = dy / dx, gy = dx / dy
  const diag = new Float64Array(n), rhs = new Float64Array(n)
  const east = new Float64Array(n), south = new Float64Array(n)
  const free = new Int32Array(n)
  let count = 0
  function branch(i: number, j: number, g: number, off: Float64Array) {
    if (kind[j] >= Void) return
    if (kind[i] === Cu && kind[j] === Cu) off[i] = g
    diag[i] += g
    diag[j] += g
    if (kind[i] === A) rhs[j] += g
    if (kind[j] === A) rhs[i] += g
  }
  for (let i = 0; i < n; i++) {
    if (kind[i] >= Void) continue
    if (kind[i] === Cu) free[count++] = i
    const x = i % nx
    if (x + 1 < nx) branch(i, i + 1, gx, east)
    if (i + nx < n) branch(i, i + nx, gy, south)
    if (edge && (x === 0 || x === nx - 1)) {
      diag[i] += 2 * gx
      if (x === 0) rhs[i] += 2 * gx
    }
  }
  const { u, iterations, residual } = potential(nx, free, count, diag, east, south, rhs, limit)
  for (let i = 0; i < n; i++) if (kind[i] === A) u[i] = 1
  let source = 0, sink = 0, energy = 0
  // Reuse the off-diagonal buffers for oriented face currents (+x right, +y down).
  function flux(i: number, j: number, g: number) {
    if (kind[j] >= Void) return 0
    const d = u[i] - u[j], q = g * d
    if (kind[i] === A) source += q
    if (kind[j] === A) source -= q
    if (kind[i] === B) sink -= q
    if (kind[j] === B) sink += q
    energy += d * q
    return q
  }
  for (let i = 0; i < n; i++) {
    if (kind[i] >= Void) continue
    const x = i % nx
    if (x + 1 < nx) east[i] = flux(i, i + 1, gx)
    if (i + nx < n) south[i] = flux(i, i + nx, gy)
    if (edge && x === 0) { source += 2 * gx * (1 - u[i]); energy += 2 * gx * (1 - u[i]) ** 2 }
    if (edge && x === nx - 1) { sink += 2 * gx * u[i]; energy += 2 * gx * u[i] ** 2 }
  }
  if (!(source > 0 && Math.abs(sink / source - 1) < 1e-6 && Math.abs(energy / source - 1) < 1e-6)) {
    throw new Error('電流収支が未収束です。格子設定を変更してください。')
  }
  const sheetR = resistivity(m.temperature) / (m.thickness * 1e-6)
  const resistance = sheetR / source, voltage = resistance * m.current
  const scale = m.current / source
  const density = new Float64Array(n)
  let peak = 0
  for (let i = 0; i < n; i++) {
    east[i] *= scale
    south[i] *= scale
    if (kind[i] === Cu) {
      const west = i % nx ? east[i - 1] : edge ? 2 * gx * (1 - u[i]) * scale : 0
      const right = edge && i % nx === nx - 1 ? 2 * gx * u[i] * scale : east[i]
      const north = i >= nx ? south[i - nx] : 0
      density[i] = Math.hypot((west + right) / (2 * dy), (north + south[i]) / (2 * dx))
      peak = Math.max(peak, density[i])
    }
    u[i] *= voltage
  }
  return { ...mesh, iterations, residual, resistance, voltage, loss: energy * sheetR * scale ** 2,
    outflow: sink * scale, potential: u, density, peak, east, south }
}

export interface Solution {
  nx: number; ny: number; dx: number; dy: number
  kind: Uint8Array
  cut: { x0: number; x1: number; y0: number; y1: number } | null
  iterations: number; residual: number
  resistance: number; voltage: number; loss: number; outflow: number
  potential: Float64Array // V
  density: Float64Array // |K| in A/mm at copper cell centres
  peak: number
  east: Float64Array; south: Float64Array // A through oriented faces
}
export type Result = { data: Solution; error?: never } | { error: string; data?: never }

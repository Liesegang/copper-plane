import { A, B, Cu, Void, type Solution } from './solver.ts'
import type { Model, Point } from './model.ts'

// Clockwise faces: top, right, bottom, left. Fractions follow the same orientation.
function facePoint(s: Solution, i: number, face: number, f: number) {
  const x = i % s.nx, y = Math.floor(i / s.nx)
  return {
    x: (x + [f, 1, 1 - f, 0][face]) * s.dx,
    y: (y + [0, f, 1, 1 - f][face]) * s.dy,
  }
}
function outward(s: Solution, i: number, face: number) {
  switch (face) {
    case 0: return i >= s.nx ? -s.south[i - s.nx] : 0
    case 1: return s.east[i]
    case 2: return s.south[i]
    default: return i % s.nx ? -s.east[i - 1] : 0
  }
}

// Advect equal-current stream tubes. The stream function changes by the signed
// face current along each edge. Join equal levels within a cell, never across voids.
export function traces(m: Model, s: Solution, lines: number) {
  if (!m.current) return []
  const start = m.current > 0 ? A : B, centre = start === A ? m.a : m.b
  const step = [-s.nx, 1, s.nx, -1]
  const seeds = []
  for (let i = 0; i < s.kind.length; i++) {
    if (s.kind[i] !== start) continue
    for (let face = 0; face < 4; face++) {
      const flux = outward(s, i, face)
      if (flux <= 0) continue
      const p = facePoint(s, i, face, 0.5)
      seeds.push({ i, face, flux, angle: Math.atan2(p.y - centre.y, p.x - centre.x) })
    }
  }
  seeds.sort((a, b) => a.angle - b.angle)
  const paths: Point[][] = []
  let sum = 0
  for (const seed of seeds) {
    while (paths.length < lines) {
      const q = (paths.length + 0.5) * Math.abs(m.current) / lines - sum
      if (q > seed.flux) break
      let i = seed.i, face = seed.face, f = q / seed.flux
      const path = [facePoint(s, i, face, f)]
      for (;;) {
        let remaining = f * outward(s, i, face)
        i += step[face]
        if (s.kind[i] !== Cu) break
        const entry = (face + 2) % 4
        let exit = false
        for (let k = 1; k <= 3; k++) {
          face = (entry + k) % 4
          const flow = outward(s, i, face)
          if (flow > 0 && remaining <= flow) {
            f = remaining / flow
            path.push(facePoint(s, i, face, f))
            exit = true
            break
          }
          remaining -= flow
        }
        if (!exit) break
      }
      paths.push(path)
    }
    sum += seed.flux
  }
  return paths
}

export type Branch = { from: Point; to: Point; ma: number }

// Sum fine-grid face currents across block interfaces, preserving Kirchhoff's law.
// Splitting on the cut edges prevents even a narrow slot being bridged by a block.
export function network(s: Solution) {
  const { nx, ny, dx, dy, cut } = s
  const stride = Math.max(1, Math.round(Math.max(nx, ny) / 20))
  function bounds(size: number, a?: number, b?: number) {
    const edges = [0, size]
    if (a !== undefined && b !== undefined) edges.push(a, b)
    for (let j = stride; j < size - stride / 2; j += stride) {
      if (edges.every(e => Math.abs(e - j) > stride / 3)) edges.push(j)
    }
    return [...new Set(edges)].sort((x, y) => x - y)
  }
  const xs = bounds(nx, cut?.x0, cut?.x1), ys = bounds(ny, cut?.y0, cut?.y1)
  const branches: Branch[] = []
  let max = 0
  function add(from: Point, to: Point, amps: number) {
    const ma = amps * 1000
    branches.push({ from, to, ma })
    max = Math.max(max, Math.abs(ma))
  }
  for (let y = 1; y < ys.length; y++) for (let x = 1; x < xs.length; x++) {
    const left = xs[x - 1], right = xs[x], top = ys[y - 1], bottom = ys[y]
    if (s.kind[top * nx + left] >= Void) continue
    const p = { x: (left + right) * dx / 2, y: (top + bottom) * dy / 2 }
    if (right < nx && s.kind[top * nx + right] < Void) {
      let q = 0
      for (let j = top; j < bottom; j++) q += s.east[j * nx + right - 1]
      add(p, { x: (right + xs[x + 1]) * dx / 2, y: p.y }, q)
    }
    if (bottom < ny && s.kind[bottom * nx + left] < Void) {
      let q = 0
      for (let j = left; j < right; j++) q += s.south[bottom * nx + j]
      add(p, { x: p.x, y: (bottom + ys[y + 1]) * dy / 2 }, q)
    }
  }
  return { branches, max }
}

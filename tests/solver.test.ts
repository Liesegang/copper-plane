import assert from 'node:assert/strict'
import test from 'node:test'
import { initial, resistivity } from '../src/model.ts'
import { A, B, Cu, Floating, solve, Void } from '../src/solver.ts'
import { network, traces } from '../src/flow.ts'
import { range } from '../src/display.ts'

const m = { ...initial, resolution: 80 }
const gap = { x: 38, y: 0, width: 4, height: 35 }
function close(actual: number, expected: number, absolute: number) {
  assert.ok(Math.abs(actual - expected) <= absolute, `${actual} != ${expected} ± ${absolute}`)
}

test('rectangular foil with full edge contacts: analytic R and uniform K on unequal spacings', () => {
  const model = { ...m, width: 73, height: 28.3, current: 2.6, temperature: 55, resolution: 43 }
  const s = solve(model, { edge: true })
  const exact = 1.724e-8 * (1 + 0.00393 * 35) * model.width / (model.height * 18e-6)
  console.log('edge contact R [Ω], analytic [Ω], relative error', s.resistance, exact, Math.abs(s.resistance / exact - 1))
  close(s.resistance / exact, 1, 1e-8)
  for (const k of s.density) close(k, model.current / model.height, 1e-8)
  for (let x = 0; x < s.nx; x++) close(s.potential[x] / s.voltage, 1 - (x + 0.5) / s.nx, 1e-9)
})

test('terminal current, local conservation, independent sum of I²R on a slotted plane', () => {
  const model = { ...m, slot: gap, current: 3.75 }
  const s = solve(model)
  let source = 0, sink = 0, heat = 0, worst = 0
  for (let i = 0; i < s.kind.length; i++) {
    const net = s.east[i] + s.south[i] - (i % s.nx ? s.east[i - 1] : 0) - (i >= s.nx ? s.south[i - s.nx] : 0)
    if (s.kind[i] === A) { source += net; assert.equal(s.potential[i], s.voltage) }
    else if (s.kind[i] === B) { sink -= net; assert.equal(s.potential[i], 0) }
    else worst = Math.max(worst, Math.abs(net))
    heat += (s.east[i] ** 2 * s.dx / s.dy + s.south[i] ** 2 * s.dy / s.dx) * 1.724e-8 / 18e-6
  }
  console.log('A in/out, worst cell imbalance [A], relative power error', source, sink, worst, Math.abs(heat / (model.current * s.voltage) - 1))
  close(source, model.current, 1e-10); close(sink, model.current, 1e-8)
  assert.ok(worst < 1e-9)
  close(heat, s.loss, 1e-11); close(heat, model.current * s.voltage, 1e-10)
  assert.ok(s.resistance > solve(m).resistance)
})

test('mirror symmetry, exchanging contacts, negative and zero current', () => {
  const s = solve(m), swapped = solve({ ...m, a: m.b, b: m.a })
  const reverse = solve({ ...m, current: -1 }), zero = solve({ ...m, current: 0 })
  close(swapped.resistance, s.resistance, 1e-11)
  close(reverse.loss, s.loss, 1e-12)
  assert.equal(zero.resistance, s.resistance); assert.equal(zero.loss, 0)
  assert.equal(zero.peak, 0); assert.equal(traces({ ...m, current: 0 }, zero, 17).length, 0)
  for (let i = 0; i < s.kind.length; i++) {
    const x = i % s.nx, y = Math.floor(i / s.nx)
    close(s.potential[i] + s.potential[y * s.nx + s.nx - 1 - x], s.voltage, 1e-11)
    close(s.density[i], s.density[(s.ny - y - 1) * s.nx + x], 1e-9)
    close(s.east[i], -swapped.east[i], 1e-9)
    close(reverse.east[i], -s.east[i], 1e-12)
    close(reverse.potential[i], -s.potential[i], 1e-12)
    assert.ok(zero.density[i] === 0 && zero.potential[i] === 0)
  }
})

test('thickness, temperature and excitation scaling distinguish K from J', () => {
  const base = solve(m), thick = solve({ ...m, thickness: 36 }), twice = solve({ ...m, current: 2 })
  const hot = solve({ ...m, temperature: 80 })
  close(thick.resistance * 2, base.resistance, 1e-12)
  close(thick.peak, base.peak, 1e-12)
  const doubledThickness = { ...m, thickness: 36 }
  close(range(doubledThickness, thick, 'K').max, base.peak, 1e-12)
  close(range(doubledThickness, thick, 'J').max, base.peak / 0.036, 1e-12)
  close(hot.voltage / base.voltage, resistivity(80) / resistivity(20), 1e-12)
  close(twice.voltage, 2 * base.voltage, 1e-12)
  close(twice.loss, 4 * base.loss, 1e-12); close(twice.peak, 2 * base.peak, 1e-12)
})

test('two discs: refinement sensitivity of R and local peak', () => {
  const values = [80, 160, 320].map(resolution => {
    const s = solve({ ...initial, resolution })
    console.log('long edge, R [mΩ], peak J [A/mm²], iterations, residual', resolution, s.resistance * 1000, s.peak / 0.018, s.iterations, s.residual)
    return s.resistance
  })
  const relative = Math.abs(values[1] / values[2] - 1)
  console.log('160 to 320 relative R difference', relative)
  assert.ok(relative < 0.06)
})

test('stream tubes and coarse branches stay on conducting cells, detour around the cut in either direction', () => {
  for (const current of [-1, 1]) {
    const model = { ...m, slot: gap, current }
    const s = solve(model)
    const paths = traces(model, s, 19)
    assert.equal(paths.length, 19)
    for (const path of paths) {
      const last = path.at(-1)!, sink = current > 0 ? m.b : m.a
      assert.ok(Math.hypot(last.x - sink.x, last.y - sink.y) < 3)
      assert.ok(path.some(p => p.x === 40 && p.y >= 35))
      for (let j = 1; j < path.length; j++) {
        const x = (path[j - 1].x + path[j].x) / 2, y = (path[j - 1].y + path[j].y) / 2
        assert.ok(x >= 0 && x < m.width && y >= 0 && y < m.height)
        assert.equal(s.kind[Math.floor(x) + s.nx * Math.floor(y)], Cu)
      }
    }
    const { branches } = network(s)
    let through = 0
    for (const b of branches) {
      if (b.from.x < 40 && b.to.x >= 40) { through += b.ma; assert.ok(b.from.y >= 35) }
    }
    close(through, 1000 * current, 1e-5)
  }
})

test('disconnection, floating foil, overlaps, off-board, under-resolved geometry and unconverged solve', () => {
  const slot = { ...gap, height: 50 }
  assert.throws(() => solve({ ...m, slot }), /断線/)
  assert.throws(() => solve({ ...m, slot: { ...slot, x: m.a.x } }), /接触/)
  assert.throws(() => solve({ ...m, b: m.a }), /重な/)
  assert.throws(() => solve({ ...m, a: { x: 1, y: 20 } }), /銅箔の外/)
  assert.throws(() => solve({ ...m, slot: { ...gap, y: 40 } }), /銅箔内/)
  assert.throws(() => solve({ ...m, diameter: 1 }), /格子/)
  assert.throws(() => solve({ ...m, slot: { ...gap, width: 0.1 } }), /格子/)
  assert.throws(() => solve(m, { limit: 1 }), /未収束/)
  const s = solve({ ...m, slot: { ...slot, x: 75 } })
  assert.equal(s.kind[75], Void); assert.equal(s.kind[79], Floating)
  close(s.outflow, 1, 1e-8)
})

// Conjugate gradients with IC(0) for a symmetric five-point stencil.
// Only free cells are in the linear system; fixed values enter through rhs.
export function potential(nx: number, free: Int32Array, count: number,
  diag: Float64Array, east: Float64Array, south: Float64Array,
  rhs: Float64Array, limit: number) {
  const n = diag.length
  const inv = new Float64Array(n)
  const u = new Float64Array(n)
  const r = new Float64Array(n)
  const z = new Float64Array(n)
  const p = new Float64Array(n)
  const ap = new Float64Array(n)
  for (let k = 0; k < count; k++) {
    const i = free[k]
    const l = i ? east[i - 1] ** 2 * inv[i - 1] : 0
    const t = i >= nx ? south[i - nx] ** 2 * inv[i - nx] : 0
    inv[i] = 1 / (diag[i] - l - t)
    u[i] = 0.5
  }
  function multiply(x: Float64Array) {
    for (let k = 0; k < count; k++) {
      const i = free[k]
      ap[i] = diag[i] * x[i] - (i ? east[i - 1] * x[i - 1] : 0)
        - (i >= nx ? south[i - nx] * x[i - nx] : 0)
        - (east[i] ? east[i] * x[i + 1] : 0) - (south[i] ? south[i] * x[i + nx] : 0)
    }
  }
  function residual() {
    multiply(u)
    let norm2 = 0
    for (let k = 0; k < count; k++) {
      const i = free[k]
      r[i] = rhs[i] - ap[i]
      norm2 += r[i] ** 2
    }
    return norm2
  }
  let norm2 = residual()
  let prev = 0
  let iterations = 0
  while (norm2 > 1e-20 && iterations < limit) {
    for (let k = 0; k < count; k++) {
      const i = free[k]
      z[i] = (r[i] + (i ? east[i - 1] * z[i - 1] : 0)
        + (i >= nx ? south[i - nx] * z[i - nx] : 0)) * inv[i]
    }
    let rz = 0
    for (let k = count - 1; k >= 0; k--) {
      const i = free[k]
      z[i] += inv[i] * ((east[i] ? east[i] * z[i + 1] : 0) + (south[i] ? south[i] * z[i + nx] : 0))
      rz += r[i] * z[i]
    }
    const beta = prev ? rz / prev : 0
    prev = rz
    for (let k = 0; k < count; k++) {
      const i = free[k]
      p[i] = z[i] + beta * p[i]
    }
    multiply(p)
    let pap = 0
    for (let k = 0; k < count; k++) {
      const i = free[k]
      pap += p[i] * ap[i]
    }
    const alpha = rz / pap
    norm2 = 0
    for (let k = 0; k < count; k++) {
      const i = free[k]
      u[i] += alpha * p[i]
      r[i] -= alpha * ap[i]
      norm2 += r[i] ** 2
    }
    iterations++
    if (norm2 <= 1e-20) norm2 = residual()
  }
  if (!(norm2 <= 1e-20)) throw new Error('未収束です。格子設定または形状を変更してください。')
  return { u, iterations, residual: Math.sqrt(norm2) }
}

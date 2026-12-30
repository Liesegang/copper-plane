export type Point = { x: number; y: number }
export type Slot = Point & { width: number; height: number }
export type Model = {
  width: number; height: number; thickness: number; diameter: number
  a: Point; b: Point; slot: Slot | null
  current: number; temperature: number; resolution: number
}

export const initial: Model = {
  width: 80, height: 50, thickness: 18, diameter: 4,
  a: { x: 10, y: 25 }, b: { x: 70, y: 25 }, slot: null,
  current: 1, temperature: 20, resolution: 160,
}

export function resistivity(temperature: number) {
  return 1.724e-8 * (1 + 0.00393 * (temperature - 20)) // Ω m
}

export function grid(m: Model) {
  const scale = m.resolution / Math.max(m.width, m.height)
  const nx = Math.max(2, Math.round(m.width * scale))
  const ny = Math.max(2, Math.round(m.height * scale))
  return { nx, ny, dx: m.width / nx, dy: m.height / ny }
}

export function validate(m: Model, edgeElectrodes = false) {
  const { a, b, width, height, diameter, slot } = m
  const r = diameter / 2
  if (!(width >= 5 && height >= 5 && width <= 500 && height <= 500)) return '幅と高さは 5〜500 mm で指定してください。'
  if (!(m.resolution >= 8 && m.resolution <= 400 && Number.isInteger(m.resolution))) return '格子の分割数が不正です。'
  if (!(m.thickness >= 1 && m.thickness <= 500)) return '銅厚は 1〜500 µm で指定してください。'
  if (!(m.temperature >= -50 && m.temperature <= 200)) return '温度は −50〜200 °C で指定してください。'
  if (!(Math.abs(m.current) <= 1000)) return '電流は −1000〜1000 A で指定してください。'
  if (edgeElectrodes) return slot ? '全面電極は矩形のみです。' : null
  if (!(diameter > 0 && diameter <= Math.min(width, height))) return '端子径を銅箔の短辺以下の正の値にしてください。'
  for (const p of [a, b]) {
    if (!(p.x >= r && p.x <= width - r && p.y >= r && p.y <= height - r)) return '端子が銅箔の外にあります。座標または径を調整してください。'
  }
  if (Math.hypot(a.x - b.x, a.y - b.y) <= diameter) return '端子が重なるか接触しています。端子を離してください。'
  if (slot) {
    const { x, y, width: w, height: h } = slot
    if (!(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width + 1e-9 && y + h <= height + 1e-9)) return 'スリットの左上座標と寸法を銅箔内に収めてください。'
    for (const p of [a, b]) {
      if (Math.hypot(Math.max(x - p.x, p.x - x - w, 0), Math.max(y - p.y, p.y - y - h, 0)) <= r) return 'スリットと端子が接触しています。'
    }
  }
  const { dx, dy } = grid(m)
  if (diameter < 2 * Math.max(dx, dy)) return '端子径が格子 2 個分未満です。解像度または径を上げてください。'
  return null
}

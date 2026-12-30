import { solve, type Result } from './solver.ts'
import type { Model } from './model.ts'

self.onmessage = ({ data: model }: MessageEvent<Model>) => {
  let reply: Result
  try {
    reply = { data: solve(model) }
  } catch (e) {
    if (!(e instanceof Error)) throw e
    reply = { error: e.message }
  }
  const d = reply.data
  self.postMessage(reply, { transfer: d ? [d.kind.buffer, d.potential.buffer, d.density.buffer, d.east.buffer, d.south.buffer] : [] })
}

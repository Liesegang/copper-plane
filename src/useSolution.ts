import { useEffect, useState } from 'react'
import type { Model } from './model.ts'
import type { Result } from './solver.ts'

export function useSolution(model: Model) {
  const [result, setResult] = useState<{ model: Model; reply: Result }>()
  useEffect(() => {
    // Coalesce drag events. Termination cancels expensive obsolete solves too.
    let worker: Worker | undefined
    const timer = setTimeout(() => {
      worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<Result>) => setResult({ model, reply: e.data })
      worker.onerror = () => setResult({ model, reply: { error: '計算処理を開始できません。ページを再読み込みしてください。' } })
      worker.postMessage(model)
    }, 45)
    return () => { clearTimeout(timer); worker?.terminate() }
  }, [model])
  return result?.model === model ? result.reply : undefined
}

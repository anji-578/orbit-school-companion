import { Eyebrow } from '../../components/ui/primitives'
import type { PaperAspectScore } from '../../types'

export function PaperAspectMap({ aspects }: { aspects: PaperAspectScore[] }) {
  if (!aspects.length) return null
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2.5">
      <Eyebrow>Weakness map (6 aspects)</Eyebrow>
      <ul className="space-y-2">
        {aspects.map((a) => (
          <li key={a.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-200">{a.label}</span>
              <span
                className={`font-bold tabular-nums ${
                  a.score < 40 ? 'text-rose-300' : a.score < 60 ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {a.score}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  a.score < 40 ? 'bg-rose-400' : a.score < 60 ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.max(4, a.score)}%` }}
              />
            </div>
            <p className="text-[10px] text-slate-400 leading-snug">{a.evidence}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

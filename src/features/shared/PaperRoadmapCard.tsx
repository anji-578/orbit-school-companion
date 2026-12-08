import { useOrbitStore } from '../../store/orbitStore'
import { Eyebrow } from '../../components/ui/primitives'
import { roadmapProgress } from '@/domain/paper-roadmap'

/** Shows the banked 14-day plan produced after paper evaluation. */
export function PaperRoadmapCard() {
  const learningRoadmap = useOrbitStore((s) => s.learningRoadmap)
  const completeRoadmapItem = useOrbitStore((s) => s.completeRoadmapItem)
  if (!learningRoadmap) return null

  const prog = roadmapProgress(learningRoadmap)

  return (
    <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-3 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Eyebrow>Your 14-day roadmap</Eyebrow>
          <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
            {learningRoadmap.summaryForStudent}
          </p>
        </div>
        <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-white/10 text-slate-200">
          {prog.pct}% done
        </span>
      </div>
      <ol className="space-y-2">
        {learningRoadmap.items.map((item) => (
          <li
            key={item.id}
            className={`rounded-lg border px-3 py-2.5 ${
              item.status === 'done'
                ? 'border-emerald-500/25 bg-emerald-500/10'
                : 'border-white/10 bg-black/20'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Day {item.dayStart}–{item.dayEnd} · {item.kind.replace('_', ' ')}
                </p>
                <p className="text-xs font-bold text-white">{item.title}</p>
                <p className="text-[11px] text-slate-400 leading-snug">{item.detail}</p>
                <p className="text-[10px] text-[var(--accent2)]">Exit: {item.exitCheck}</p>
              </div>
              {item.status === 'todo' ? (
                <button
                  type="button"
                  onClick={() => completeRoadmapItem(item.id)}
                  className="shrink-0 text-[10px] font-bold px-2.5 py-1.5 rounded-lg border border-white/15 text-slate-200 hover:bg-white/5"
                >
                  Mark done
                </button>
              ) : (
                <span className="shrink-0 text-[10px] font-bold text-emerald-300">Done</span>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="text-[10px] text-slate-500 leading-snug">
        Loop: evaluate → weakness map → banked roadmap → practice → re-scan (Day 13–14). Not official marks.
      </p>
    </div>
  )
}

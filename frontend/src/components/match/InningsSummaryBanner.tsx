'use client';

import { Sparkles } from 'lucide-react';
import { InningsSummary } from '@/lib/types';

export function InningsSummaryBanner({ innings }: { innings: InningsSummary[] }) {
  const completedWithHighlights = innings.filter(
    (inn) => inn.completed && inn.summaryHighlights.length > 0,
  );

  if (completedWithHighlights.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {completedWithHighlights.map((inn) => (
        <section
          key={inn.inningsNumber}
          aria-label={`Innings ${inn.inningsNumber} AI summary`}
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4"
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <Sparkles className="h-4 w-4" />
            <span>
              Innings {inn.inningsNumber} Highlights — {inn.battingTeam} ({inn.runs}/{inn.wickets} in {inn.overs} ov)
            </span>
          </div>
          <ul className="mt-2 space-y-1 text-sm text-slate-200 list-disc list-inside">
            {inn.summaryHighlights.map((highlight, idx) => (
              <li key={idx}>{highlight}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

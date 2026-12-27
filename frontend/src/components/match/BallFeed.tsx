'use client';

import { Sparkles } from 'lucide-react';
import { BallEventData } from '@/lib/types';

function getDeliveryBadge(ball: BallEventData): { label: string; className: string } {
  if (ball.isWicket) {
    return {
      label: 'W',
      className: 'bg-rose-500/20 text-rose-300 border-rose-500/50 font-bold',
    };
  }
  if (ball.extraType === 'WIDE') {
    return {
      label: `${ball.totalRuns}wd`,
      className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      label: ball.runsOffBat > 0 ? `${ball.runsOffBat}nb` : 'NB',
      className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    };
  }
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    return {
      label: `${ball.totalRuns}${ball.extraType === 'BYE' ? 'b' : 'lb'}`,
      className: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    };
  }
  if (ball.runsOffBat === 6) {
    return {
      label: '6',
      className: 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50 font-bold',
    };
  }
  if (ball.runsOffBat === 4) {
    return {
      label: '4',
      className: 'bg-sky-500/20 text-sky-300 border-sky-500/40 font-bold',
    };
  }
  if (ball.totalRuns === 0) {
    return {
      label: '0',
      className: 'bg-slate-800 text-slate-400 border-slate-700',
    };
  }
  return {
    label: String(ball.totalRuns),
    className: 'bg-navy-700 text-slate-100 border-slate-600',
  };
}

export function BallFeed({ balls }: { balls: BallEventData[] }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  if (ordered.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-navy-900 p-6 text-center text-sm text-slate-400">
        No deliveries recorded yet. Waiting for the next ball...
      </div>
    );
  }

  return (
    <div className="space-y-2.5" aria-label="Ball by ball feed">
      {ordered.map((ball) => {
        const badge = getDeliveryBadge(ball);
        const overBallDisplay = `${ball.over - 1}.${ball.ballInOver}`;

        return (
          <article
            key={ball.id || ball.seq}
            className="rounded-xl border border-slate-800 bg-navy-900 p-3.5 transition-colors hover:border-slate-700"
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 pt-0.5">
                <span className="text-xs font-semibold text-slate-400 tabular-nums">
                  {overBallDisplay}
                </span>
                <span
                  className={`inline-flex h-8 min-w-[34px] items-center justify-center rounded-lg border px-2 text-xs tabular-nums ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    <strong className="text-slate-200">{ball.bowlerName}</strong> to{' '}
                    <strong className="text-slate-200">{ball.strikerName}</strong>
                  </span>
                  <span className="tabular-nums text-slate-500">
                    Inn {ball.innings} • {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets}
                  </span>
                </div>

                <p className="mt-1 text-sm text-slate-100">
                  {ball.isWicket ? (
                    <span className="font-semibold text-rose-300">
                      OUT! {ball.dismissedPlayer} ({ball.wicketType})
                    </span>
                  ) : ball.extraType !== 'NONE' ? (
                    <span className="text-amber-200">
                      {ball.extraType.replace('_', ' ')} (+{ball.totalRuns} run{ball.totalRuns === 1 ? '' : 's'})
                    </span>
                  ) : ball.runsOffBat === 4 ? (
                    <span className="font-semibold text-sky-300">FOUR runs!</span>
                  ) : ball.runsOffBat === 6 ? (
                    <span className="font-semibold text-emerald-300">SIX runs!</span>
                  ) : ball.totalRuns === 0 ? (
                    <span className="text-slate-400">Dot ball, no run.</span>
                  ) : (
                    <span>
                      {ball.totalRuns} run{ball.totalRuns === 1 ? '' : 's'} taken.
                    </span>
                  )}
                </p>

                <div className="mt-2 flex items-start gap-1.5 text-xs">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  {ball.commentary ? (
                    <p className="text-slate-300">{ball.commentary}</p>
                  ) : ball.commentaryStatus === 'UNAVAILABLE' ? (
                    <p className="text-slate-500 italic">
                      AI commentary unavailable (Gemini API key not configured).
                    </p>
                  ) : ball.commentaryStatus === 'FAILED' ? (
                    <p className="text-slate-500 italic">AI commentary generation timed out.</p>
                  ) : (
                    <p className="text-slate-500">Generating AI commentary...</p>
                  )}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

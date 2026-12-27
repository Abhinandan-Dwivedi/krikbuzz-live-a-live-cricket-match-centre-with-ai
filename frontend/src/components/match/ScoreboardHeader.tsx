'use client';

import { MatchDetail } from '@/lib/types';
import { ConnectionStatusBadge, WicketAlertToggle } from '@/components/ui/StatusBadge';
import { WsConnectionStatus } from '@/lib/store';

function getBallChipStyle(label: string): string {
  if (label.startsWith('W') && !label.startsWith('Wd')) {
    return 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-bold';
  }
  if (label === '6') {
    return 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50 font-bold';
  }
  if (label === '4') {
    return 'bg-sky-500/20 text-sky-300 border-sky-500/40 font-bold';
  }
  if (label.includes('wd') || label.includes('Wd') || label.includes('nb') || label.includes('Nb')) {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }
  if (label === '0') {
    return 'bg-slate-800 text-slate-400 border-slate-700';
  }
  return 'bg-navy-700 text-slate-100 border-slate-600';
}

export function ScoreboardHeader({
  match,
  connectionStatus,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
  isOfflineFallback,
}: {
  match: MatchDetail;
  connectionStatus: WsConnectionStatus;
  wicketAlertsEnabled: boolean;
  onToggleWicketAlerts: () => void;
  isOfflineFallback?: boolean;
}) {
  const latestBall = match.recentBalls[match.recentBalls.length - 1];
  const snap = latestBall?.scoreSnapshot;
  const live = match.liveScore;
  const firstInnings = match.innings.find((i) => i.inningsNumber === 1);
  const currentOverBalls = live?.currentOverBalls ?? snap?.currentOverBalls ?? [];

  return (
    <section
      aria-label="Live Scoreboard"
      className="rounded-2xl border border-slate-800 bg-navy-900 p-4 sm:p-6 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold uppercase tracking-wider text-emerald-400">
              Innings {match.currentInnings} of 2
            </span>
            <span>•</span>
            <span>{match.venue}</span>
            {isOfflineFallback && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                OFFLINE CACHE
              </span>
            )}
          </div>
          <h1 className="mt-1 text-lg sm:text-xl font-bold text-white">{match.title}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <WicketAlertToggle enabled={wicketAlertsEnabled} onToggle={onToggleWicketAlerts} />
          <ConnectionStatusBadge status={connectionStatus} />
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3 md:items-center">
        <div className="md:col-span-2">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-sm font-semibold uppercase tracking-wide text-emerald-400">
              {match.battingTeam}
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white tabular-nums">
                {live ? `${live.runs}/${live.wickets}` : '0/0'}
              </span>
              <span className="text-lg font-medium text-slate-300 tabular-nums">
                ({live?.overs ?? '0.0'} / {match.maxOvers} ov)
              </span>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-300">
            <span>
              CRR: <strong className="text-white tabular-nums">{live?.runRate.toFixed(2) ?? '0.00'}</strong>
            </span>
            {match.targetRuns !== null && (
              <>
                <span>
                  Target: <strong className="text-emerald-300 tabular-nums">{match.targetRuns}</strong>
                </span>
                <span>
                  Need{' '}
                  <strong className="text-white tabular-nums">
                    {Math.max(0, match.targetRuns - (live?.runs ?? 0))}
                  </strong>{' '}
                  off{' '}
                  <strong className="text-white tabular-nums">
                    {Math.max(0, match.maxOvers * 6 - (live?.legalBalls ?? 0))}
                  </strong>{' '}
                  balls
                </span>
                {live && live.requiredRunRate !== null && (
                  <span>
                    RRR: <strong className="text-amber-300 tabular-nums">{live.requiredRunRate.toFixed(2)}</strong>
                  </span>
                )}
              </>
            )}
            {firstInnings && match.currentInnings === 2 && (
              <span className="text-slate-400">
                1st Inn: {firstInnings.battingTeam} {firstInnings.runs}/{firstInnings.wickets} ({firstInnings.overs})
              </span>
            )}
          </div>

          {match.resultText && (
            <div className="mt-2 inline-block rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-semibold text-emerald-300">
              {match.resultText}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>This Over (Over {match.predictionState.currentOver})</span>
            <span className="tabular-nums">Seq #{match.lastSeq}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 min-h-[28px]">
            {currentOverBalls.length === 0 ? (
              <span className="text-xs text-slate-500">Waiting for first ball of the over...</span>
            ) : (
              currentOverBalls.map((label, idx) => (
                <span
                  key={`${idx}-${label}`}
                  className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 text-xs tabular-nums ${getBallChipStyle(
                    label,
                  )}`}
                >
                  {label}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {snap && (
        <div className="mt-4 grid gap-2 border-t border-slate-800 pt-3 text-xs sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg bg-navy-800/70 px-3 py-2">
            <span className="font-medium text-white">
              {snap.striker.name} <span className="text-emerald-400">*</span>
            </span>
            <span className="text-slate-300 tabular-nums">
              <strong className="text-white">{snap.striker.runs}</strong> ({snap.striker.balls})
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-navy-800/40 px-3 py-2">
            <span className="text-slate-300">{snap.nonStriker.name}</span>
            <span className="text-slate-400 tabular-nums">
              <strong className="text-slate-200">{snap.nonStriker.runs}</strong> ({snap.nonStriker.balls})
            </span>
          </div>
          <div className="flex items-center justify-between rounded-lg bg-navy-800/40 px-3 py-2">
            <span className="text-slate-300">{snap.bowler.name}</span>
            <span className="text-slate-400 tabular-nums">
              <strong className="text-white">
                {snap.bowler.wickets}-{snap.bowler.runs}
              </strong>{' '}
              ({snap.bowler.overs})
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

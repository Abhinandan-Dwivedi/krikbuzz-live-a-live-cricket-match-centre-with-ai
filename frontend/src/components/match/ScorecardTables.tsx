'use client';

import { MatchDetail } from '@/lib/types';

export function ScorecardTables({ match }: { match: MatchDetail }) {
  const inningsNumbers = match.innings.map((i) => i.inningsNumber);

  if (inningsNumbers.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-navy-900 p-6 text-center text-sm text-slate-400">
        Scorecard will appear once play starts.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {inningsNumbers.map((innNum) => {
        const inn = match.innings.find((i) => i.inningsNumber === innNum);
        const batters = match.scorecard.batting.filter((b) => b.inningsNumber === innNum);
        const bowlers = match.scorecard.bowling.filter((b) => b.inningsNumber === innNum);

        return (
          <div key={innNum} className="rounded-xl border border-slate-800 bg-navy-900 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-800 bg-navy-800/60 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Innings {innNum}: {inn?.battingTeam}
                </h3>
                <p className="text-xs text-slate-400">Extras: {inn?.extras ?? 0}</p>
              </div>
              <div className="text-right tabular-nums">
                <span className="text-base font-bold text-emerald-400">
                  {inn?.runs ?? 0}/{inn?.wickets ?? 0}
                </span>
                <span className="ml-2 text-xs text-slate-400">({inn?.overs ?? '0.0'} ov)</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Batter</th>
                    <th className="px-3 py-2.5 text-right font-medium">R</th>
                    <th className="px-3 py-2.5 text-right font-medium">B</th>
                    <th className="px-3 py-2.5 text-right font-medium">4s</th>
                    <th className="px-3 py-2.5 text-right font-medium">6s</th>
                    <th className="px-4 py-2.5 text-right font-medium">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {batters.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-4 text-center text-slate-500">
                        No batters have faced a delivery yet.
                      </td>
                    </tr>
                  ) : (
                    batters.map((b) => (
                      <tr key={b.playerId} className="hover:bg-navy-800/40">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-white">
                            {b.name} {!b.isOut && <span className="text-emerald-400">*</span>}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {b.isOut ? b.dismissalText : 'not out'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-white tabular-nums">{b.runs}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{b.balls}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{b.fours}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{b.sixes}</td>
                        <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">{b.strikeRate.toFixed(1)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {bowlers.length > 0 && (
              <div className="border-t border-slate-800 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-navy-950/40 text-slate-400">
                    <tr>
                      <th className="px-4 py-2 font-medium">Bowler</th>
                      <th className="px-3 py-2 text-right font-medium">O</th>
                      <th className="px-3 py-2 text-right font-medium">R</th>
                      <th className="px-3 py-2 text-right font-medium">W</th>
                      <th className="px-4 py-2 text-right font-medium">Econ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {bowlers.map((bw) => (
                      <tr key={bw.playerId} className="hover:bg-navy-800/40">
                        <td className="px-4 py-2 font-medium text-slate-200">{bw.name}</td>
                        <td className="px-3 py-2 text-right text-slate-300 tabular-nums">{bw.overs}</td>
                        <td className="px-3 py-2 text-right text-slate-300 tabular-nums">{bw.runs}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-400 tabular-nums">
                          {bw.wickets}
                        </td>
                        <td className="px-4 py-2 text-right text-slate-300 tabular-nums">{bw.economy.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

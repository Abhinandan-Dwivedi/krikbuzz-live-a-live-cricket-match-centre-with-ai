'use client';

import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/lib/api';

export function LeaderboardPanel({ matchId }: { matchId: string }) {
  const { user } = useAuth();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['leaderboard', matchId, user?.id ?? 'anon'],
    queryFn: () => api.getLeaderboard(matchId),
  });

  const entries = data?.leaderboard ?? [];
  const currentUserEntry = data?.currentUserEntry ?? null;

  return (
    <section aria-label="Prediction Leaderboard" className="rounded-xl border border-slate-800 bg-navy-900 p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-white">Live Leaderboard</h2>
        </div>
        {currentUserEntry && (
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
            Your Rank: #{currentUserEntry.rank} ({currentUserEntry.totalPoints} pts)
          </span>
        )}
      </div>

      {isLoading ? (
        <div className="py-6 text-center text-xs text-slate-400">Loading leaderboard...</div>
      ) : isError ? (
        <div className="py-6 text-center text-xs text-rose-400">Failed to load leaderboard.</div>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-navy-950/60 p-4 text-center text-xs text-slate-400">
          No predictions scored yet. Submit an over prediction to appear here!
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-2 font-medium">#</th>
                <th className="py-2 pr-2 font-medium">Fan</th>
                <th className="py-2 px-2 text-right font-medium">Exact</th>
                <th className="py-2 pl-2 text-right font-medium">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {entries.slice(0, 15).map((entry) => {
                const isMe = user?.id === entry.userId;
                return (
                  <tr key={entry.userId} className={isMe ? 'bg-emerald-500/10' : ''}>
                    <td className="py-2 pr-2 font-semibold text-slate-300 tabular-nums">
                      {entry.rank}
                    </td>
                    <td className="py-2 pr-2 font-medium text-white">
                      {entry.username} {isMe && <span className="text-emerald-400">(You)</span>}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-300 tabular-nums">
                      {entry.correctPredictions}/{entry.totalPredictions}
                    </td>
                    <td className="py-2 pl-2 text-right font-bold text-emerald-400 tabular-nums">
                      {entry.totalPoints}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

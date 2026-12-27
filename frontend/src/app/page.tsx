'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bot, MessageSquare, Radio, Target, Trophy } from 'lucide-react';
import { api } from '@/lib/api';
import { useMatchWebSocket } from '@/hooks/useMatchWebSocket';
import { useAuth } from '@/hooks/useAuth';
import { useMatchStore } from '@/lib/store';
import { ConnectionStatusBadge } from '@/components/ui/StatusBadge';

export default function HomePage() {
  const { token } = useAuth();
  const connectionStatus = useMatchStore((s) => s.connectionStatus);

  const { data: matchesData, isLoading: matchesLoading, isError: matchesError } = useQuery({
    queryKey: ['matches'],
    queryFn: api.getMatches,
  });

  const { data: demoData } = useQuery({
    queryKey: ['match', 'demo'],
    queryFn: () => api.getMatch('demo'),
  });

  useMatchWebSocket('demo', demoData?.match.lastSeq, token);

  const demoMatch = demoData?.match;
  const matches = matchesData?.matches ?? [];

  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-800 bg-navy-900 p-6 sm:p-8 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 text-xs font-semibold text-emerald-400">
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            REAL-TIME MATCH CENTRE
          </span>
          <ConnectionStatusBadge status={connectionStatus} />
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-2 lg:items-center">
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Every Ball. Sub-Second. <span className="text-emerald-400">Zero Missed Moments.</span>
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
              Follow the always-live <strong className="text-white">demo</strong> T10 match with instant WebSocket delivery,
              sequence-safe reconnect replay, over predictions, AI-moderated fan chat, and grounded Gemini match Q&amp;A.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href="/matches/demo"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-navy-950 hover:bg-emerald-400 transition-colors"
              >
                <span>Open Live Match Centre</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-navy-800 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 transition-colors"
              >
                Join Predictions &amp; Chat
              </Link>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-navy-950/80 p-5">
            {demoMatch ? (
              <div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{demoMatch.venue}</span>
                  <span className="font-semibold text-emerald-400">Innings {demoMatch.currentInnings}</span>
                </div>
                <div className="mt-2 text-base font-bold text-white">{demoMatch.title}</div>
                <div className="mt-4 flex items-baseline justify-between">
                  <div>
                    <div className="text-xs font-semibold uppercase text-emerald-400">
                      {demoMatch.battingTeam}
                    </div>
                    <div className="text-3xl font-extrabold text-white tabular-nums">
                      {demoMatch.liveScore
                        ? `${demoMatch.liveScore.runs}/${demoMatch.liveScore.wickets}`
                        : '0/0'}
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-300 tabular-nums">
                    <div>Overs: {demoMatch.liveScore?.overs ?? '0.0'} / {demoMatch.maxOvers}</div>
                    <div className="mt-1">CRR: {demoMatch.liveScore?.runRate.toFixed(2) ?? '0.00'}</div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs">
                  <span className="text-slate-400">
                    Recent: {demoMatch.liveScore?.currentOverBalls?.join(' · ') || 'Match underway'}
                  </span>
                  <Link href="/matches/demo" className="font-semibold text-emerald-400 hover:underline">
                    Full Scorecard →
                  </Link>
                </div>
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400">
                Connecting to live demo match...
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Match features" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/matches/demo?tab=feed"
          className="rounded-xl border border-slate-800 bg-navy-900 p-4 hover:border-emerald-500/40 transition-colors"
        >
          <Radio className="h-5 w-5 text-emerald-400" />
          <h2 className="mt-2.5 text-sm font-semibold text-white">Live Ball Feed &amp; Scorecard</h2>
          <p className="mt-1 text-xs text-slate-400">
            Sequence-numbered deliveries with replay recovery and AI ball commentary.
          </p>
        </Link>
        <Link
          href="/matches/demo?tab=predict"
          className="rounded-xl border border-slate-800 bg-navy-900 p-4 hover:border-emerald-500/40 transition-colors"
        >
          <Target className="h-5 w-5 text-emerald-400" />
          <h2 className="mt-2.5 text-sm font-semibold text-white">Over Predictions</h2>
          <p className="mt-1 text-xs text-slate-400">
            Lock 0-5, 6-10, or 11+ run buckets before each over begins.
          </p>
        </Link>
        <Link
          href="/matches/demo?tab=chat"
          className="rounded-xl border border-slate-800 bg-navy-900 p-4 hover:border-emerald-500/40 transition-colors"
        >
          <MessageSquare className="h-5 w-5 text-emerald-400" />
          <h2 className="mt-2.5 text-sm font-semibold text-white">Moderated Fan Chat</h2>
          <p className="mt-1 text-xs text-slate-400">
            Real-time stadium chat protected by Redis rate limits and Gemini moderation.
          </p>
        </Link>
        <Link
          href="/matches/demo?tab=ask"
          className="rounded-xl border border-slate-800 bg-navy-900 p-4 hover:border-emerald-500/40 transition-colors"
        >
          <Bot className="h-5 w-5 text-emerald-400" />
          <h2 className="mt-2.5 text-sm font-semibold text-white">Ask the Match AI</h2>
          <p className="mt-1 text-xs text-slate-400">
            Ask grounded statistical questions answered directly from verified DB records.
          </p>
        </Link>
      </section>

      <section aria-label="Active matches">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-white">Live &amp; Active Matches</h2>
          <span className="text-xs text-slate-400">{matches.length} match(es)</span>
        </div>

        {matchesLoading ? (
          <div className="rounded-xl border border-slate-800 bg-navy-900 p-6 text-sm text-slate-400">
            Loading matches...
          </div>
        ) : matchesError ? (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-300">
            Unable to reach backend API. Verify the backend server is running.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {matches.map((m) => (
              <Link
                key={m.id}
                href={`/matches/${m.id}`}
                className="rounded-xl border border-slate-800 bg-navy-900 p-5 hover:border-emerald-500/40 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                    {m.status}
                  </span>
                  <span className="text-xs text-slate-400">ID: {m.id}</span>
                </div>
                <h3 className="mt-2 text-base font-bold text-white">{m.title}</h3>
                <div className="mt-3 flex items-center justify-between text-sm">
                  <span className="text-slate-300">
                    {m.teamAShort} vs {m.teamBShort}
                  </span>
                  <span className="font-bold text-emerald-400 tabular-nums">
                    {m.liveScore ? `${m.liveScore.runs}/${m.liveScore.wickets} (${m.liveScore.overs})` : '0/0'}
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
                  <Trophy className="h-3.5 w-3.5 text-amber-400" />
                  <span>Open match centre, predictions &amp; leaderboard</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

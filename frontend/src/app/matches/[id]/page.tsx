'use client';

import { use, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, ClipboardList, MessageSquare, Radio, Target } from 'lucide-react';
import { AskMatchPanel } from '@/components/ai/AskMatchPanel';
import { FanChatPanel } from '@/components/chat/FanChatPanel';
import { BallFeed } from '@/components/match/BallFeed';
import { InningsSummaryBanner } from '@/components/match/InningsSummaryBanner';
import { ScoreboardHeader } from '@/components/match/ScoreboardHeader';
import { ScorecardTables } from '@/components/match/ScorecardTables';
import { LeaderboardPanel } from '@/components/predictions/LeaderboardPanel';
import { PredictionPanel } from '@/components/predictions/PredictionPanel';
import { useAuth } from '@/hooks/useAuth';
import { useMatchWebSocket } from '@/hooks/useMatchWebSocket';
import { api } from '@/lib/api';
import { MobileTab, useMatchStore } from '@/lib/store';
import { MatchDetail } from '@/lib/types';

const MOBILE_TABS: { id: MobileTab; label: string; icon: typeof Radio }[] = [
  { id: 'feed', label: 'Live', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Bot },
];

export default function MatchCentrePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: matchId } = use(params);
  const { token } = useAuth();

  const connectionStatus = useMatchStore((s) => s.connectionStatus);
  const activeTab = useMatchStore((s) => s.activeTab);
  const setActiveTab = useMatchStore((s) => s.setActiveTab);
  const wicketNotificationsEnabled = useMatchStore((s) => s.wicketNotificationsEnabled);
  const setWicketNotificationsEnabled = useMatchStore((s) => s.setWicketNotificationsEnabled);

  const [offlineMatch, setOfflineMatch] = useState<MatchDetail | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['match', matchId],
    queryFn: () => api.getMatch(matchId),
  });

  useEffect(() => {
    if (isError && typeof window !== 'undefined') {
      const cached = localStorage.getItem(`krikbuzz_offline_match_${matchId}`);
      if (cached) {
        try {
          setOfflineMatch(JSON.parse(cached) as MatchDetail);
        } catch {
          // Ignore invalid cache
        }
      }
    }
  }, [isError, matchId]);

  useMatchWebSocket(matchId, data?.match.lastSeq, token);

  const handleToggleWicketAlerts = async () => {
    if (wicketNotificationsEnabled) {
      setWicketNotificationsEnabled(false);
      return;
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        setWicketNotificationsEnabled(true);
      }
    }
  };

  const match = data?.match ?? offlineMatch;

  if (isLoading && !match) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl border border-slate-800 bg-navy-900" />
        <div className="h-72 animate-pulse rounded-2xl border border-slate-800 bg-navy-900" />
      </div>
    );
  }

  if (!match) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-300">
        Match &quot;{matchId}&quot; could not be loaded. Check that the backend server is running.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ScoreboardHeader
        match={match}
        connectionStatus={connectionStatus}
        wicketAlertsEnabled={wicketNotificationsEnabled}
        onToggleWicketAlerts={handleToggleWicketAlerts}
        isOfflineFallback={Boolean(!data?.match && offlineMatch)}
      />

      <InningsSummaryBanner innings={match.innings} />

      {/* Mobile Tab Switcher */}
      <nav
        aria-label="Match sections"
        className="grid grid-cols-5 gap-1 rounded-xl border border-slate-800 bg-navy-900 p-1 lg:hidden"
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-emerald-500 text-navy-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Desktop 3-Column Dashboard / Mobile Tabbed View */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left/Center Column: Feed & Scorecard */}
        <div className="space-y-5 lg:col-span-7">
          <div className={activeTab === 'feed' ? 'block' : 'hidden lg:block'}>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Live Ball-by-Ball Feed
              </h2>
              <span className="text-xs text-slate-500">Latest on top</span>
            </div>
            <BallFeed balls={match.recentBalls} />
          </div>

          <div className={activeTab === 'scorecard' ? 'block' : 'hidden lg:block'}>
            <h2 className="mb-2.5 text-sm font-semibold uppercase tracking-wider text-slate-300">
              Full Scorecard
            </h2>
            <ScorecardTables match={match} />
          </div>
        </div>

        {/* Right Column: Predictions, Leaderboard, Ask AI, Fan Chat */}
        <div className="space-y-5 lg:col-span-5">
          <div className={activeTab === 'predict' ? 'block space-y-5' : 'hidden lg:block lg:space-y-5'}>
            <PredictionPanel match={match} />
            <LeaderboardPanel matchId={match.id} />
          </div>

          <div className={activeTab === 'ask' ? 'block' : 'hidden lg:block'}>
            <AskMatchPanel matchId={match.id} />
          </div>

          <div className={activeTab === 'chat' ? 'block' : 'hidden lg:block'}>
            <FanChatPanel matchId={match.id} />
          </div>
        </div>
      </div>
    </div>
  );
}

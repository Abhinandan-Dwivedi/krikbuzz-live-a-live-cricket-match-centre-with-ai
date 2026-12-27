'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Lock, Target } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';
import { BucketLabel, MatchDetail } from '@/lib/types';

const BUCKETS: { value: BucketLabel; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5 Runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 Runs', hint: 'Steady scoring' },
  { value: '11+', label: '11+ Runs', hint: 'Big hitting' },
];

export function PredictionPanel({ match }: { match: MatchDetail }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selectedBucket, setSelectedBucket] = useState<BucketLabel | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const nextOver = match.predictionState.nextOpenOver;
  const targetInnings = match.currentInnings;

  const { data: myPredsData } = useQuery({
    queryKey: ['my-predictions', match.id],
    queryFn: () => api.getMyPredictions(match.id),
    enabled: Boolean(user),
  });

  const existingForNextOver = myPredsData?.predictions.find(
    (p) => p.innings === targetInnings && p.over === nextOver,
  );

  const mutation = useMutation({
    mutationFn: (bucket: BucketLabel) => {
      if (!nextOver) {
        throw new Error('No upcoming over available to predict in this innings.');
      }
      return api.submitPrediction(match.id, {
        innings: targetInnings,
        over: nextOver,
        bucket,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSelectedBucket(null);
      void queryClient.invalidateQueries({ queryKey: ['my-predictions', match.id] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard', match.id] });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to submit prediction');
      }
    },
  });

  const pastPredictions = (myPredsData?.predictions ?? []).slice().reverse().slice(0, 6);

  return (
    <section aria-label="Over Run Predictions" className="rounded-xl border border-slate-800 bg-navy-900 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Predict Next Over</h2>
        </div>
        <span className="text-xs text-slate-400">10 pts exact • 3 pts adjacent</span>
      </div>

      {!user ? (
        <div className="mt-3 rounded-lg border border-slate-800 bg-navy-950/60 p-3 text-xs text-slate-300">
          <Link href="/login" className="font-semibold text-emerald-400 hover:underline">
            Log in
          </Link>{' '}
          or{' '}
          <Link href="/signup" className="font-semibold text-emerald-400 hover:underline">
            Sign up
          </Link>{' '}
          to submit over predictions and climb the live leaderboard.
        </div>
      ) : nextOver === null || match.status === 'COMPLETED' ? (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-800 bg-navy-950/60 p-3 text-xs text-slate-400">
          <Lock className="h-4 w-4 text-amber-400 shrink-0" />
          <span>All overs in this innings have started or match is wrapping up. Next over opens soon.</span>
        </div>
      ) : existingForNextOver ? (
        <div className="mt-3 flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
          <div className="flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Prediction locked in for <strong>Inn {targetInnings}, Over {nextOver}</strong>:{' '}
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold">
                {existingForNextOver.bucket}
              </span>
            </span>
          </div>
          <span className="text-slate-400">Pending result</span>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>
              Predicting <strong className="text-white">Innings {targetInnings}, Over {nextOver}</strong>
            </span>
            {match.predictionState.currentOverStarted && (
              <span className="text-slate-400">
                Over {match.predictionState.currentOver} locked
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((b) => {
              const active = selectedBucket === b.value;
              return (
                <button
                  key={b.value}
                  type="button"
                  disabled={mutation.isPending}
                  onClick={() => setSelectedBucket(b.value)}
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-emerald-400 bg-emerald-500/20 text-white'
                      : 'border-slate-700 bg-navy-800 text-slate-200 hover:border-slate-500'
                  }`}
                >
                  <div className="text-xs font-bold">{b.label}</div>
                  <div className="text-[11px] text-slate-400">{b.hint}</div>
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs text-rose-400">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={!selectedBucket || mutation.isPending}
            onClick={() => selectedBucket && mutation.mutate(selectedBucket)}
            className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {mutation.isPending
              ? 'Submitting prediction...'
              : selectedBucket
                ? `Lock In "${selectedBucket}" for Over ${nextOver}`
                : 'Select a run bucket'}
          </button>
        </div>
      )}

      {user && pastPredictions.length > 0 && (
        <div className="mt-4 border-t border-slate-800 pt-3">
          <h3 className="text-xs font-medium text-slate-400 mb-2">Your Recent Predictions</h3>
          <div className="space-y-1.5">
            {pastPredictions.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-lg bg-navy-950/60 px-3 py-1.5 text-xs"
              >
                <span className="text-slate-300">
                  Inn {p.innings} • Ov {p.over}:{' '}
                  <strong className="text-white">{p.bucket}</strong>
                </span>
                {p.scoredAt ? (
                  <span
                    className={`font-semibold tabular-nums ${
                      (p.points ?? 0) === 10
                        ? 'text-emerald-400'
                        : (p.points ?? 0) > 0
                          ? 'text-amber-300'
                          : 'text-slate-400'
                    }`}
                  >
                    Actual: {p.actualRuns} ({p.actualBucket}) • +{p.points} pts
                  </span>
                ) : (
                  <span className="text-slate-500">Waiting for over completion</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

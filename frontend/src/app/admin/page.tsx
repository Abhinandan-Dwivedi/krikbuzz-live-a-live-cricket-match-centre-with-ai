'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Play, RotateCcw, ShieldAlert, Square, StepForward } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';

export default function AdminPage() {
  const { user, isLoading } = useAuth();
  const queryClient = useQueryClient();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (action: 'ball' | 'start' | 'stop' | 'reset') => api.simulateMatch('demo', action),
    onSuccess: (res, action) => {
      setErrorMessage(null);
      setStatusMessage(`Action "${action}" succeeded: ${JSON.stringify(res.status ?? 'ok')}`);
      void queryClient.invalidateQueries({ queryKey: ['match', 'demo'] });
    },
    onError: (err) => {
      setStatusMessage(null);
      setErrorMessage(err instanceof ApiError ? err.message : 'Admin action failed');
    },
  });

  if (isLoading) {
    return <div className="py-10 text-sm text-slate-400">Checking permissions...</div>;
  }

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-lg py-10">
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-amber-400" />
          <h1 className="mt-3 text-lg font-bold text-white">Admin Access Required</h1>
          <p className="mt-1 text-xs text-slate-300">
            Simulation endpoints are strictly protected on the backend server for ADMIN users only.
          </p>
          <Link
            href="/matches/demo"
            className="mt-4 inline-block rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-navy-950"
          >
            Back to Live Match
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-navy-900 p-6">
        <h1 className="text-xl font-bold text-white">Demo Match Simulator Controls</h1>
        <p className="mt-1 text-xs text-slate-400">
          Directly invokes <code className="text-emerald-400">POST /api/matches/demo/simulate</code> with your admin JWT.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate('ball')}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <StepForward className="h-4 w-4" />
            <span>Simulate Next Ball</span>
          </button>

          <button
            type="button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate('start')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-navy-800 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Play className="h-4 w-4 text-emerald-400" />
            <span>Start Auto Loop</span>
          </button>

          <button
            type="button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate('stop')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-navy-800 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Square className="h-4 w-4 text-amber-400" />
            <span>Pause Auto Loop</span>
          </button>

          <button
            type="button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate('reset')}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Start Fresh Match Cycle</span>
          </button>
        </div>

        {statusMessage && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div role="alert" className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}

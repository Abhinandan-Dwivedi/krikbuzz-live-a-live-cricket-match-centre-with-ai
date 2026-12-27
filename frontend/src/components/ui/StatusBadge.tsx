'use client';

import { Bell, BellOff, Wifi, WifiOff } from 'lucide-react';
import { WsConnectionStatus } from '@/lib/store';

export function ConnectionStatusBadge({ status }: { status: WsConnectionStatus }) {
  if (status === 'connected') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-400 border border-emerald-500/30"
        aria-label="Realtime connection active"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
        LIVE STREAM
      </span>
    );
  }

  if (status === 'reconnecting' || status === 'connecting') {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-300 border border-amber-500/30"
        aria-label="Reconnecting to live stream"
      >
        <Wifi className="h-3.5 w-3.5 animate-pulse" />
        {status === 'reconnecting' ? 'RECONNECTING...' : 'CONNECTING...'}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-400 border border-slate-700"
      aria-label="Stream disconnected"
    >
      <WifiOff className="h-3.5 w-3.5" />
      OFFLINE
    </span>
  );
}

export function WicketAlertToggle({
  enabled,
  onToggle,
}: {
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={enabled}
      aria-label={enabled ? 'Disable wicket push notifications' : 'Enable wicket push notifications'}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
        enabled
          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
          : 'border-slate-700 bg-navy-800 text-slate-300 hover:border-slate-600'
      }`}
    >
      {enabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
      <span>{enabled ? 'Wicket Alerts On' : 'Wicket Alerts'}</span>
    </button>
  );
}

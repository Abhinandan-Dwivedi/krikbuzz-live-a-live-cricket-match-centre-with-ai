'use client';

import { create } from 'zustand';

export type WsConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
export type MobileTab = 'feed' | 'scorecard' | 'predict' | 'chat' | 'ask';

interface MatchUiState {
  connectionStatus: WsConnectionStatus;
  lastSeqByMatch: Record<string, number>;
  activeTab: MobileTab;
  wicketNotificationsEnabled: boolean;
  setConnectionStatus: (status: WsConnectionStatus) => void;
  setLastSeq: (matchId: string, seq: number) => void;
  setActiveTab: (tab: MobileTab) => void;
  setWicketNotificationsEnabled: (enabled: boolean) => void;
}

export const useMatchStore = create<MatchUiState>((set) => ({
  connectionStatus: 'disconnected',
  lastSeqByMatch: {},
  activeTab: 'feed',
  wicketNotificationsEnabled: false,
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setLastSeq: (matchId, seq) =>
    set((state) => ({
      lastSeqByMatch: {
        ...state.lastSeqByMatch,
        [matchId]: Math.max(state.lastSeqByMatch[matchId] ?? 0, seq),
      },
    })),
  setActiveTab: (activeTab) => set({ activeTab }),
  setWicketNotificationsEnabled: (wicketNotificationsEnabled) =>
    set({ wicketNotificationsEnabled }),
}));

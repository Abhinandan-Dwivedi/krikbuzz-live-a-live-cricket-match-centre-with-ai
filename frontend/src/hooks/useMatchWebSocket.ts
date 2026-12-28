'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getWsBaseUrl } from '@/lib/api';
import { useMatchStore } from '@/lib/store';
import { BallEventData, ChatMessage, MatchDetail } from '@/lib/types';

type InboundWsEvent =
  | {
      type: 'ball';
      seq: number;
      matchId: string;
      ball: BallEventData;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      ballId: string;
      commentary: string;
      commentaryStatus: string;
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'leaderboard_update';
      matchId: string;
      innings: number;
      over: number;
      actualRuns: number;
      actualBucket: string;
    }
  | {
      type: 'innings_summary';
      matchId: string;
      cycle: number;
      inningsNumber: number;
      battingTeam: string;
      runs: number;
      wickets: number;
      overs: string;
      summaryStatus: string;
      highlights: string[];
    };

export function useMatchWebSocket(matchId: string, initialLastSeq: number | undefined, token: string | null) {
  const queryClient = useQueryClient();
  const setConnectionStatus = useMatchStore((s) => s.setConnectionStatus);
  const setLastSeq = useMatchStore((s) => s.setLastSeq);

  const lastSeqRef = useRef<number>(0);
  const reconnectAttemptsRef = useRef<number>(0);
  const socketRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof initialLastSeq === 'number' && initialLastSeq > lastSeqRef.current) {
      lastSeqRef.current = initialLastSeq;
      setLastSeq(matchId, initialLastSeq);
    }
  }, [initialLastSeq, matchId, setLastSeq]);

  useEffect(() => {
    if (typeof initialLastSeq !== 'number') {
      return;
    }

    unmountedRef.current = false;

    const connect = () => {
      if (unmountedRef.current) {
        return;
      }

      // Close any existing socket cleanly before opening a new one
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }

      setConnectionStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

      const params = new URLSearchParams({
        matchId,
        since: String(lastSeqRef.current),
      });
      if (token) {
        params.set('token', token);
      }

      const ws = new WebSocket(`${getWsBaseUrl()}/ws?${params.toString()}`);
      socketRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptsRef.current = 0;
        setConnectionStatus('connected');
      };

      ws.onmessage = (msgEvent) => {
        try {
          const event = JSON.parse(String(msgEvent.data)) as InboundWsEvent;

          if (event.type === 'ball') {
            if (event.seq <= lastSeqRef.current) {
              return;
            }
            lastSeqRef.current = event.seq;
            setLastSeq(matchId, event.seq);

            const snap = event.ball.scoreSnapshot;
            let cycleChanged = false;

            queryClient.setQueryData<{ match: MatchDetail }>(['match', matchId], (prev) => {
              if (!prev) {
                return prev;
              }
              const prevMatch = prev.match;
              if (snap.cycle !== prevMatch.currentCycle) {
                cycleChanged = true;
              }

              const alreadyHasBall = prevMatch.recentBalls.some((b) => b.seq === event.ball.seq);
              const updatedRecentBalls = alreadyHasBall
                ? prevMatch.recentBalls
                : [...prevMatch.recentBalls, event.ball].slice(-48);

              const updatedInnings = prevMatch.innings.map((inn) =>
                inn.inningsNumber === snap.innings
                  ? {
                      ...inn,
                      runs: snap.runs,
                      wickets: snap.wickets,
                      legalBalls: snap.legalBalls,
                      overs: snap.overs,
                      runRate: snap.runRate,
                    }
                  : inn,
              );

              const overBallsCount = updatedRecentBalls.filter(
                (b) => b.cycle === snap.cycle && b.innings === snap.innings && b.over === snap.currentOver,
              ).length;

              const nextOpenOver =
                overBallsCount > 0 ? snap.currentOver + 1 : snap.currentOver;

              const nextMatch: MatchDetail = {
                ...prevMatch,
                lastSeq: Math.max(prevMatch.lastSeq, event.seq),
                currentCycle: snap.cycle,
                currentInnings: snap.innings,
                battingTeam: snap.battingTeam,
                bowlingTeam: snap.bowlingTeam,
                targetRuns: snap.targetRuns,
                status: snap.status,
                resultText: snap.resultText,
                innings: updatedInnings,
                liveScore: {
                  runs: snap.runs,
                  wickets: snap.wickets,
                  legalBalls: snap.legalBalls,
                  overs: snap.overs,
                  runRate: snap.runRate,
                  requiredRunRate: snap.requiredRunRate,
                  currentOverBalls: snap.currentOverBalls,
                },
                predictionState: {
                  currentInnings: snap.innings,
                  currentOver: snap.currentOver,
                  currentOverStarted: overBallsCount > 0,
                  nextOpenOver: nextOpenOver <= prevMatch.maxOvers ? nextOpenOver : null,
                },
                recentBalls: updatedRecentBalls,
              };

              try {
                localStorage.setItem(`krikbuzz_offline_match_${matchId}`, JSON.stringify(nextMatch));
              } catch {
                // Ignore quota errors
              }

              return { match: nextMatch };
            });

            // Keep full batting/bowling tables synced when wicket falls, over ends, or cycle flips
            if (cycleChanged || event.ball.isWicket || (event.ball.isLegal && snap.legalBalls % 6 === 0)) {
              void queryClient.invalidateQueries({ queryKey: ['match', matchId] });
            }

            // Bonus: Wicket browser notification when opted-in
            if (
              event.ball.isWicket &&
              useMatchStore.getState().wicketNotificationsEnabled &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              new Notification(`WICKET! ${event.ball.dismissedPlayer || event.ball.strikerName}`, {
                body: `${event.ball.wicketType ?? 'Out'} b ${event.ball.bowlerName} • ${snap.battingTeam} ${snap.runs}/${snap.wickets} (${snap.overs})`,
              });
            }
          } else if (event.type === 'commentary') {
            queryClient.setQueryData<{ match: MatchDetail }>(['match', matchId], (prev) => {
              if (!prev) {
                return prev;
              }
              return {
                match: {
                  ...prev.match,
                  recentBalls: prev.match.recentBalls.map((b) =>
                    b.id === event.ballId || b.seq === event.seq
                      ? { ...b, commentary: event.commentary, commentaryStatus: event.commentaryStatus }
                      : b,
                  ),
                },
              };
            });
          } else if (event.type === 'chat') {
            queryClient.setQueryData<{ messages: ChatMessage[] }>(['chat', matchId], (prev) => {
              if (!prev) {
                return { messages: [event.message] };
              }
              if (prev.messages.some((m) => m.id === event.message.id)) {
                return prev;
              }
              return {
                messages: [...prev.messages, event.message].slice(-100),
              };
            });
          } else if (event.type === 'leaderboard_update') {
            void queryClient.invalidateQueries({ queryKey: ['leaderboard', matchId] });
            void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
          } else if (event.type === 'innings_summary') {
            queryClient.setQueryData<{ match: MatchDetail }>(['match', matchId], (prev) => {
              if (!prev) {
                return prev;
              }
              return {
                match: {
                  ...prev.match,
                  innings: prev.match.innings.map((inn) =>
                    inn.inningsNumber === event.inningsNumber
                      ? {
                          ...inn,
                          summaryStatus: event.summaryStatus,
                          summaryHighlights: event.highlights,
                        }
                      : inn,
                  ),
                },
              };
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (unmountedRef.current) {
          setConnectionStatus('disconnected');
          return;
        }
        setConnectionStatus('reconnecting');
        const delayMs = Math.min(1000 * Math.pow(1.6, reconnectAttemptsRef.current), 8000);
        reconnectAttemptsRef.current += 1;
        timerRef.current = setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      unmountedRef.current = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
      setConnectionStatus('disconnected');
    };
  }, [matchId, token, typeof initialLastSeq === 'number', queryClient, setConnectionStatus, setLastSeq]);
}

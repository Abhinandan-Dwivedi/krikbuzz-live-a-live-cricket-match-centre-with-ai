'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Send } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';

export function FanChatPanel({ matchId }: { matchId: string }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['chat', matchId],
    queryFn: () => api.getChatHistory(matchId),
  });

  const mutation = useMutation({
    mutationFn: (messageText: string) => api.sendChatMessage(matchId, messageText),
    onSuccess: (res) => {
      setText('');
      setErrorBanner(null);
      queryClient.setQueryData(['chat', matchId], (prev: { messages: typeof res.message[] } | undefined) => {
        if (!prev) {
          return { messages: [res.message] };
        }
        if (prev.messages.some((m) => m.id === res.message.id)) {
          return prev;
        }
        return { messages: [...prev.messages, res.message] };
      });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setErrorBanner(`Blocked by AI moderation: ${err.message}`);
        } else if (err.status === 429) {
          setErrorBanner('Slow down! Rate limit: 5 messages per 10 seconds.');
        } else {
          setErrorBanner(err.message);
        }
      } else {
        setErrorBanner('Failed to send message.');
      }
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || mutation.isPending) {
      return;
    }
    mutation.mutate(trimmed);
  };

  const messages = data?.messages ?? [];

  return (
    <section aria-label="Live Fan Chat" className="flex flex-col rounded-xl border border-slate-800 bg-navy-900 p-4 h-[420px]">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Fan Chat</h2>
        </div>
        <span className="text-[11px] text-slate-400">AI moderated • 5 msg / 10s</span>
      </div>

      <div className="mt-3 flex-1 overflow-y-auto space-y-2 pr-1">
        {isLoading ? (
          <p className="text-xs text-slate-400">Loading chat history...</p>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
            No messages yet. Start the stadium chatter!
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="rounded-lg bg-navy-950/70 px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-400">{msg.username}</span>
                <time className="text-[10px] text-slate-500" dateTime={msg.createdAt}>
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
              </div>
              <p className="mt-1 text-slate-200 break-words">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      {errorBanner && (
        <div role="alert" className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
          {errorBanner}
        </div>
      )}

      {user ? (
        <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
          <label htmlFor="fan-chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="fan-chat-input"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            placeholder="Cheer for your team..."
            className="flex-1 rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!text.trim() || mutation.isPending}
            aria-label="Send chat message"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{mutation.isPending ? '...' : 'Send'}</span>
          </button>
        </form>
      ) : (
        <div className="mt-3 rounded-lg border border-slate-800 bg-navy-950/60 p-2.5 text-center text-xs text-slate-400">
          <Link href="/login" className="font-semibold text-emerald-400 hover:underline">
            Log in
          </Link>{' '}
          to join fan chat.
        </div>
      )}
    </section>
  );
}

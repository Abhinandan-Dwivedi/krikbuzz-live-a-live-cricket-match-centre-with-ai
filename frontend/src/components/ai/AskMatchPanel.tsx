'use client';

import { FormEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Bot, Mic, Send, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '@/lib/api';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Which bowler has taken the most wickets?',
  'What is the current run rate?',
  'What happened in the last over?',
  'How many balls have been played?',
];

interface QaItem {
  question: string;
  answer: string;
  supported: boolean;
}

export function AskMatchPanel({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QaItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  const mutation = useMutation({
    mutationFn: (q: string) => api.askMatch(matchId, q),
    onSuccess: (res, asked) => {
      setErrorMsg(null);
      setQuestion('');
      setHistory((prev) => [...prev, { question: asked, answer: res.answer, supported: res.supported }]);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Failed to query Ask the Match AI.');
      }
    },
  });

  const submitQuestion = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || mutation.isPending) {
      return;
    }
    mutation.mutate(trimmed);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitQuestion(question);
  };

  // Bonus: Voice "Ask the match" using browser SpeechRecognition when supported
  const handleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorMsg('Voice input is not supported in this browser.');
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onstart: () => void;
      onend: () => void;
      onerror: () => void;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      start: () => void;
    };

    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => {
      setIsListening(false);
      setErrorMsg('Could not capture voice input.');
    };
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) {
        setQuestion(transcript);
        submitQuestion(transcript);
      }
    };
    recognition.start();
  };

  return (
    <section aria-label="Ask the Match AI" className="rounded-xl border border-slate-800 bg-navy-900 p-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Ask the Match</h2>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" />
          Grounded in live DB stats
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={mutation.isPending}
            onClick={() => submitQuestion(q)}
            className="rounded-full border border-slate-700 bg-navy-800 px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-white transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="mt-3 max-h-60 overflow-y-auto space-y-2.5">
        {history.length === 0 ? (
          <p className="text-xs text-slate-400">
            Ask any factual question about scores, batters, bowlers, run rate, or overs. Answers are strictly verified against stored match records.
          </p>
        ) : (
          history.map((item, idx) => (
            <div key={idx} className="rounded-lg border border-slate-800 bg-navy-950/70 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-emerald-300">Q: {item.question}</div>
              <p className="text-slate-200 leading-relaxed">{item.answer}</p>
            </div>
          ))
        )}
      </div>

      {errorMsg && (
        <div role="alert" className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about top scorer, overs, wickets..."
          className="flex-1 rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
        />
        <button
          type="button"
          onClick={handleVoiceInput}
          aria-label="Voice question input"
          title="Ask with voice"
          className={`rounded-lg border px-2.5 py-2 text-xs transition-colors ${
            isListening
              ? 'border-rose-400 bg-rose-500/20 text-rose-300'
              : 'border-slate-700 bg-navy-800 text-slate-300 hover:border-slate-500'
          }`}
        >
          <Mic className="h-3.5 w-3.5" />
        </button>
        <button
          type="submit"
          disabled={!question.trim() || mutation.isPending}
          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{mutation.isPending ? 'Thinking...' : 'Ask'}</span>
        </button>
      </form>
    </section>
  );
}

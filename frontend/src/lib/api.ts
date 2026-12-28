import {
  BallEventData,
  BucketLabel,
  ChatMessage,
  LeaderboardEntry,
  MatchDetail,
  MatchSummary,
  PredictionRecord,
  User,
} from './types';

let runtimeApiUrl: string | null = null;
let runtimeWsUrl: string | null = null;

export function setRuntimeUrls(apiUrl?: string | null, wsUrl?: string | null): void {
  if (apiUrl && apiUrl.trim()) {
    runtimeApiUrl = apiUrl.trim().replace(/\/+$/, '');
  }
  if (wsUrl && wsUrl.trim()) {
    runtimeWsUrl = wsUrl.trim().replace(/\/+$/, '');
  }
}

export function getApiBaseUrl(): string {
  return (
    runtimeApiUrl ||
    process.env.NEXT_API_URL?.replace(/\/+$/, '') ||
    'http://localhost:5000'
  );
}

export function getWsBaseUrl(): string {
  return (
    runtimeWsUrl ||
    process.env.NEXT_WS_URL?.replace(/\/+$/, '') ||
    getApiBaseUrl().replace(/^http/, 'ws')
  );
}

const TOKEN_STORAGE_KEY = 'krikbuzz_auth_token';
const USER_STORAGE_KEY = 'krikbuzz_auth_user';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, message: string, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return sessionStorage.getItem(TOKEN_STORAGE_KEY) || localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function getStoredUser(): User | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const raw = localStorage.getItem(USER_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function persistSession(token: string, user: User): void {
  if (typeof window === 'undefined') {
    return;
  }
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  if (typeof window === 'undefined') {
    return;
  }
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers,
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof data.error === 'string' ? data.error : `Request failed (${response.status})`;
    const code = typeof data.code === 'string' ? data.code : 'API_ERROR';
    throw new ApiError(response.status, message, code);
  }

  return data as T;
}

export const api = {
  health: () => apiRequest<{ status: string }>('/api/health'),

  signup: (payload: { name: string; email: string; password: string }) =>
    apiRequest<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => apiRequest<{ user: User }>('/api/auth/me'),

  getMatches: () => apiRequest<{ matches: MatchSummary[] }>('/api/matches'),

  getMatch: (id: string) => apiRequest<{ match: MatchDetail }>(`/api/matches/${encodeURIComponent(id)}`),

  getBallsSince: (id: string, since: number) =>
    apiRequest<{ balls: BallEventData[] }>(
      `/api/matches/${encodeURIComponent(id)}/balls?since=${encodeURIComponent(since)}`,
    ),

  getLeaderboard: (id: string) =>
    apiRequest<{ leaderboard: LeaderboardEntry[]; currentUserEntry: LeaderboardEntry | null }>(
      `/api/matches/${encodeURIComponent(id)}/leaderboard`,
    ),

  getMyPredictions: (id: string) =>
    apiRequest<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(id)}/predictions/me`,
    ),

  submitPrediction: (
    id: string,
    payload: { innings: number; over: number; bucket: BucketLabel },
  ) =>
    apiRequest<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(id)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getChatHistory: (id: string) =>
    apiRequest<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat`),

  sendChatMessage: (id: string, text: string) =>
    apiRequest<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  askMatch: (id: string, question: string) =>
    apiRequest<{ answer: string; supported: boolean; grounded: boolean }>(
      `/api/matches/${encodeURIComponent(id)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      },
    ),

  simulateMatch: (id: string, action: 'ball' | 'start' | 'stop' | 'reset' = 'ball') =>
    apiRequest<Record<string, unknown>>(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
};

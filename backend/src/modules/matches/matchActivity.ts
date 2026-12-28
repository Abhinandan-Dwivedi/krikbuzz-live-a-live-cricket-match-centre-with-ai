const lastActivityByMatch = new Map<string, number>();

export function touchMatchActivity(matchId: string): void {
  lastActivityByMatch.set(matchId, Date.now());
}

export function isMatchRecentlyViewed(matchId: string, windowMs = 120_000): boolean {
  const ts = lastActivityByMatch.get(matchId);
  if (!ts) {
    return false;
  }
  return Date.now() - ts <= windowMs;
}

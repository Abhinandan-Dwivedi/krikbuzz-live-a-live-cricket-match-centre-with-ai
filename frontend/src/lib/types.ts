export type Role = 'FAN' | 'ADMIN';
export type BucketLabel = '0-5' | '6-10' | '11+';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt?: string;
}

export interface ScoreSnapshot {
  cycle: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  targetRuns: number | null;
  requiredRunRate: number | null;
  currentOver: number;
  currentOverBalls: string[];
  striker: {
    name: string;
    runs: number;
    balls: number;
  };
  nonStriker: {
    name: string;
    runs: number;
    balls: number;
  };
  bowler: {
    name: string;
    overs: string;
    runs: number;
    wickets: number;
  };
  status: string;
  resultText: string | null;
}

export interface BallEventData {
  id: string;
  matchId: string;
  cycle: number;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  deliveryNumber: number;
  isLegal: boolean;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  extraType: 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  strikerName: string;
  nonStrikerName: string;
  bowlerName: string;
  battingTeam: string;
  bowlingTeam: string;
  commentary: string | null;
  commentaryStatus: string;
  scoreSnapshot: ScoreSnapshot;
  createdAt: string;
}

export interface InningsSummary {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  completed: boolean;
  summaryStatus: string;
  summaryHighlights: string[];
}

export interface BattingRow {
  inningsNumber: number;
  playerId: string;
  name: string;
  team: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalText: string | null;
}

export interface BowlingRow {
  inningsNumber: number;
  playerId: string;
  name: string;
  team: string;
  overs: string;
  balls: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  venue: string;
  status: string;
  maxOvers: number;
  currentCycle: number;
  currentInnings: number;
  lastSeq: number;
  battingTeam: string;
  bowlingTeam: string;
  targetRuns: number | null;
  winner: string | null;
  resultText: string | null;
  innings: InningsSummary[];
  liveScore: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
    requiredRunRate: number | null;
    currentOverBalls?: string[];
  } | null;
}

export interface MatchDetail extends MatchSummary {
  predictionState: {
    currentInnings: number;
    currentOver: number;
    currentOverStarted: boolean;
    nextOpenOver: number | null;
  };
  scorecard: {
    batting: BattingRow[];
    bowling: BowlingRow[];
  };
  recentBalls: BallEventData[];
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: BucketLabel;
  points: number | null;
  actualRuns: number | null;
  actualBucket: BucketLabel | null;
  isCorrect: boolean | null;
  scoredAt: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  username: string;
  text: string;
  createdAt: string;
}

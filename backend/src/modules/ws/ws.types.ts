import { ExtraType } from '@prisma/client';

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

export interface SerializedBall {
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
  extraType: ExtraType;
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

export interface WsBallEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  ball: SerializedBall;
}

export interface WsCommentaryEvent {
  type: 'commentary';
  matchId: string;
  seq: number;
  ballId: string;
  commentary: string;
  commentaryStatus: string;
}

export interface WsChatEvent {
  type: 'chat';
  matchId: string;
  message: {
    id: string;
    matchId: string;
    userId: string;
    username: string;
    text: string;
    createdAt: string;
  };
}

export interface WsLeaderboardEvent {
  type: 'leaderboard_update';
  matchId: string;
  innings: number;
  over: number;
  actualRuns: number;
  actualBucket: string;
}

export interface WsInningsSummaryEvent {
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
}

export type WsOutboundEvent =
  | WsBallEvent
  | WsCommentaryEvent
  | WsChatEvent
  | WsLeaderboardEvent
  | WsInningsSummaryEvent;

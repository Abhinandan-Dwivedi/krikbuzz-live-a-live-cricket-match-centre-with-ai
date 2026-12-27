import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../middleware/errorHandler';
import { calculateRequiredRunRate, calculateRunRate, formatOvers, getShortBallLabel } from './cricket.engine';
import { ScoreSnapshot, SerializedBall } from '../ws/ws.types';

export function serializeBall(ball: {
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
  extraType: Prisma.BallGetPayload<object>['extraType'];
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
  scoreSnapshot: Prisma.JsonValue;
  createdAt: Date;
}): SerializedBall {
  return {
    id: ball.id,
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    deliveryNumber: ball.deliveryNumber,
    isLegal: ball.isLegal,
    runsOffBat: ball.runsOffBat,
    extraRuns: ball.extraRuns,
    totalRuns: ball.totalRuns,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer,
    strikerName: ball.strikerName,
    nonStrikerName: ball.nonStrikerName,
    bowlerName: ball.bowlerName,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    commentary: ball.commentary,
    commentaryStatus: ball.commentaryStatus,
    scoreSnapshot: ball.scoreSnapshot as unknown as ScoreSnapshot,
    createdAt: ball.createdAt.toISOString(),
  };
}

export async function listMatches() {
  const matches = await prisma.match.findMany({
    orderBy: [{ id: 'asc' }],
    include: {
      inningsList: {
        orderBy: [{ cycle: 'desc' }, { inningsNumber: 'asc' }],
      },
    },
  });

  return matches.map((m) => {
    const cycleInnings = m.inningsList.filter((i) => i.cycle === m.currentCycle);
    const activeInnings = cycleInnings.find((i) => i.inningsNumber === m.currentInnings) ?? cycleInnings[0];

    return {
      id: m.id,
      title: m.title,
      teamA: m.teamA,
      teamB: m.teamB,
      teamAShort: m.teamAShort,
      teamBShort: m.teamBShort,
      venue: m.venue,
      status: m.status,
      maxOvers: m.maxOvers,
      currentCycle: m.currentCycle,
      currentInnings: m.currentInnings,
      lastSeq: m.lastSeq,
      battingTeam: m.battingTeam,
      bowlingTeam: m.bowlingTeam,
      targetRuns: m.targetRuns,
      winner: m.winner,
      resultText: m.resultText,
      innings: cycleInnings.map((inn) => ({
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        overs: formatOvers(inn.legalBalls),
        runRate: calculateRunRate(inn.runs, inn.legalBalls),
        extras: inn.extras,
        completed: inn.completed,
        summaryStatus: inn.summaryStatus,
        summaryHighlights: Array.isArray(inn.summaryHighlights) ? inn.summaryHighlights : [],
      })),
      liveScore: activeInnings
        ? {
            runs: activeInnings.runs,
            wickets: activeInnings.wickets,
            legalBalls: activeInnings.legalBalls,
            overs: formatOvers(activeInnings.legalBalls),
            runRate: calculateRunRate(activeInnings.runs, activeInnings.legalBalls),
            requiredRunRate: calculateRequiredRunRate(
              m.targetRuns,
              activeInnings.runs,
              activeInnings.legalBalls,
              m.maxOvers,
            ),
          }
        : null,
    };
  });
}

export async function getMatchDetails(matchId: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const [inningsList, recentBallsDesc, playerStats] = await Promise.all([
    prisma.innings.findMany({
      where: { matchId, cycle: match.currentCycle },
      orderBy: { inningsNumber: 'asc' },
    }),
    prisma.ball.findMany({
      where: { matchId, cycle: match.currentCycle },
      orderBy: { seq: 'desc' },
      take: 36,
    }),
    prisma.matchPlayerStat.findMany({
      where: { matchId, cycle: match.currentCycle },
      include: { player: true },
      orderBy: [{ inningsNumber: 'asc' }, { player: { battingOrder: 'asc' } }],
    }),
  ]);

  const activeInnings =
    inningsList.find((i) => i.inningsNumber === match.currentInnings) ?? inningsList[inningsList.length - 1] ?? null;

  // Authoritative over-start status for prediction locking
  const currentOverNumber = activeInnings
    ? Math.min(match.maxOvers, Math.floor(activeInnings.legalBalls / 6) + 1)
    : 1;

  const ballsInCurrentOverCount = activeInnings
    ? await prisma.ball.count({
        where: {
          matchId,
          cycle: match.currentCycle,
          innings: match.currentInnings,
          over: currentOverNumber,
        },
      })
    : 0;

  // If the current over has >= 1 delivery bowled, it has started (locked). Next open over is currentOverNumber + 1.
  const nextOpenOver =
    activeInnings && !activeInnings.completed
      ? ballsInCurrentOverCount > 0
        ? currentOverNumber + 1
        : currentOverNumber
      : 1;

  const recentBalls = [...recentBallsDesc].reverse().map(serializeBall);
  const currentOverBalls = recentBalls
    .filter((b) => b.innings === match.currentInnings && b.over === currentOverNumber)
    .map((b) =>
      getShortBallLabel({
        extraType: b.extraType,
        isWicket: b.isWicket,
        totalRuns: b.totalRuns,
        runsOffBat: b.runsOffBat,
      }),
    );

  return {
    match: {
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      teamAShort: match.teamAShort,
      teamBShort: match.teamBShort,
      venue: match.venue,
      status: match.status,
      maxOvers: match.maxOvers,
      currentCycle: match.currentCycle,
      currentInnings: match.currentInnings,
      lastSeq: match.lastSeq,
      battingTeam: match.battingTeam,
      bowlingTeam: match.bowlingTeam,
      targetRuns: match.targetRuns,
      winner: match.winner,
      resultText: match.resultText,
      predictionState: {
        currentInnings: match.currentInnings,
        currentOver: currentOverNumber,
        currentOverStarted: ballsInCurrentOverCount > 0,
        nextOpenOver: nextOpenOver <= match.maxOvers ? nextOpenOver : null,
      },
      innings: inningsList.map((inn) => ({
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        runs: inn.runs,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        overs: formatOvers(inn.legalBalls),
        runRate: calculateRunRate(inn.runs, inn.legalBalls),
        extras: inn.extras,
        completed: inn.completed,
        summaryStatus: inn.summaryStatus,
        summaryHighlights: Array.isArray(inn.summaryHighlights) ? inn.summaryHighlights : [],
      })),
      liveScore: activeInnings
        ? {
            runs: activeInnings.runs,
            wickets: activeInnings.wickets,
            legalBalls: activeInnings.legalBalls,
            overs: formatOvers(activeInnings.legalBalls),
            runRate: calculateRunRate(activeInnings.runs, activeInnings.legalBalls),
            requiredRunRate: calculateRequiredRunRate(
              match.targetRuns,
              activeInnings.runs,
              activeInnings.legalBalls,
              match.maxOvers,
            ),
            currentOverBalls,
          }
        : null,
      scorecard: {
        batting: playerStats
          .filter((ps) => ps.ballsFaced > 0 || ps.isOut || ps.runsScored > 0)
          .map((ps) => ({
            inningsNumber: ps.inningsNumber,
            playerId: ps.playerId,
            name: ps.player.name,
            team: ps.player.team,
            runs: ps.runsScored,
            balls: ps.ballsFaced,
            fours: ps.fours,
            sixes: ps.sixes,
            strikeRate: ps.ballsFaced > 0 ? Number(((ps.runsScored * 100) / ps.ballsFaced).toFixed(1)) : 0,
            isOut: ps.isOut,
            dismissalText: ps.dismissalText,
          })),
        bowling: playerStats
          .filter((ps) => ps.oversBowledBalls > 0 || ps.runsConceded > 0 || ps.wicketsTaken > 0)
          .map((ps) => ({
            inningsNumber: ps.inningsNumber,
            playerId: ps.playerId,
            name: ps.player.name,
            team: ps.player.team,
            overs: formatOvers(ps.oversBowledBalls),
            balls: ps.oversBowledBalls,
            runs: ps.runsConceded,
            wickets: ps.wicketsTaken,
            economy: ps.oversBowledBalls > 0 ? Number(((ps.runsConceded * 6) / ps.oversBowledBalls).toFixed(2)) : 0,
          })),
      },
      recentBalls,
    },
  };
}

export async function getBallsSince(matchId: string, sinceSeq: number) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const balls = await prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: sinceSeq },
    },
    orderBy: { seq: 'asc' },
  });

  return {
    balls: balls.map(serializeBall),
  };
}

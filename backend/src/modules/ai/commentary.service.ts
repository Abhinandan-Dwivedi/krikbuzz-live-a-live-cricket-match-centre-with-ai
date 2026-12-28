import { env, isGeminiConfigured } from '../../config/env';
import { logger } from '../../config/logger';
import { prisma } from '../../lib/prisma';
import { formatOvers } from '../matches/cricket.engine';
import { isMatchRecentlyViewed } from '../matches/matchActivity';
import { getConnectedClientCount, publishMatchEvent } from '../ws/ws.server';
import { SerializedBall } from '../ws/ws.types';
import { AppError } from '../../middleware/errorHandler';
import { inningsSummaryOutputSchema } from './ai.schema';
import {
  generateGeminiJson,
  generateGeminiText,
  getCommentaryModelPool,
  hasAvailableCommentaryModel,
} from './gemini.client';

const COMMENTARY_SYSTEM_INSTRUCTION = `You are a live cricket broadcaster writing ONE crisp commentary line (max 24 words) for a single delivery.
Strict rules:
- Use ONLY the facts provided in the JSON delivery payload.
- NEVER invent player career stats, strike rates, match history, or events not in the payload.
- Return plain text only (one line, no markdown, no quotes).`;

const SUMMARY_SYSTEM_INSTRUCTION = `You are a cricket analyst summarizing a completed innings into exactly 3 concise bullet highlights.
Strict rules:
- Use ONLY the exact numbers, player names, and scores provided in the JSON payload.
- Never invent or extrapolate any statistic not explicitly provided.
- Return ONLY JSON: { "highlights": ["...", "...", "..."] }`;

export async function markBallCommentaryUnavailable(ballId: string, expectedVersion: number): Promise<void> {
  await prisma.ball.updateMany({
    where: {
      id: ballId,
      commentaryVersion: expectedVersion,
      commentaryStatus: 'PENDING',
    },
    data: {
      commentaryStatus: 'UNAVAILABLE',
    },
  });
}

export async function generateAndPersistBallCommentary(ball: SerializedBall, expectedVersion: number): Promise<void> {
  const isMatchActive =
    env.AI_COMMENTARY_MODE === 'always' ||
    getConnectedClientCount(ball.matchId) > 0 ||
    isMatchRecentlyViewed(ball.matchId);

  if (!isGeminiConfigured() || !isMatchActive || !hasAvailableCommentaryModel()) {
    await markBallCommentaryUnavailable(ball.id, expectedVersion);
    return;
  }

  const ballFacts = {
    innings: ball.innings,
    overBall: `${ball.over - 1}.${ball.ballInOver}`,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    bowler: ball.bowlerName,
    striker: ball.strikerName,
    runsOffBat: ball.runsOffBat,
    extraType: ball.extraType,
    extraRuns: ball.extraRuns,
    totalRunsThisBall: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer,
    teamScoreAfterBall: `${ball.scoreSnapshot.runs}/${ball.scoreSnapshot.wickets}`,
    oversAfterBall: ball.scoreSnapshot.overs,
    targetRuns: ball.scoreSnapshot.targetRuns,
  };

  let line: string;
  try {
    line = await generateGeminiText({
      systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
      prompt: `Write one commentary line for this delivery:\n${JSON.stringify(ballFacts)}`,
      timeoutMs: 6500,
      temperature: 0.4,
      models: getCommentaryModelPool(),
      enforceProactiveRpm: true,
    });
  } catch (err) {
    if (err instanceof AppError && (err.statusCode === 429 || err.statusCode === 503)) {
      await markBallCommentaryUnavailable(ball.id, expectedVersion);
      return;
    }
    throw err;
  }

  const cleanLine = line.replace(/\s+/g, ' ').trim().slice(0, 240);

  // Stale-job guard: only update if ball still matches expectedVersion and is not yet GENERATED
  const updated = await prisma.ball.updateMany({
    where: {
      id: ball.id,
      commentaryVersion: expectedVersion,
      commentaryStatus: { in: ['PENDING', 'FAILED'] },
    },
    data: {
      commentary: cleanLine,
      commentaryStatus: 'GENERATED',
    },
  });

  if (updated.count === 0) {
    logger.debug('Skipped stale commentary update', { ballId: ball.id, seq: ball.seq });
    return;
  }

  await publishMatchEvent({
    type: 'commentary',
    matchId: ball.matchId,
    seq: ball.seq,
    ballId: ball.id,
    commentary: cleanLine,
    commentaryStatus: 'GENERATED',
  });
}

export async function markBallCommentaryFailed(ballId: string, expectedVersion: number): Promise<void> {
  await prisma.ball.updateMany({
    where: {
      id: ballId,
      commentaryVersion: expectedVersion,
      commentaryStatus: 'PENDING',
    },
    data: {
      commentaryStatus: 'FAILED',
    },
  });
}

export async function generateAndPersistInningsSummary(
  matchId: string,
  cycle: number,
  inningsNumber: number,
): Promise<void> {
  const innings = await prisma.innings.findUnique({
    where: {
      matchId_cycle_inningsNumber: {
        matchId,
        cycle,
        inningsNumber,
      },
    },
  });

  if (!innings || !innings.completed) {
    return;
  }

  if (!isGeminiConfigured()) {
    await prisma.innings.update({
      where: { id: innings.id },
      data: { summaryStatus: 'UNAVAILABLE' },
    });
    return;
  }

  const stats = await prisma.matchPlayerStat.findMany({
    where: { matchId, cycle, inningsNumber },
    include: { player: true },
  });

  const topBatters = [...stats]
    .filter((s) => s.ballsFaced > 0 || s.runsScored > 0)
    .sort((a, b) => b.runsScored - a.runsScored || a.ballsFaced - b.ballsFaced)
    .slice(0, 3)
    .map((s) => ({
      name: s.player.name,
      runs: s.runsScored,
      balls: s.ballsFaced,
      fours: s.fours,
      sixes: s.sixes,
      isOut: s.isOut,
    }));

  const topBowlers = [...stats]
    .filter((s) => s.oversBowledBalls > 0)
    .sort((a, b) => b.wicketsTaken - a.wicketsTaken || a.runsConceded - b.runsConceded)
    .slice(0, 3)
    .map((s) => ({
      name: s.player.name,
      overs: formatOvers(s.oversBowledBalls),
      runs: s.runsConceded,
      wickets: s.wicketsTaken,
    }));

  const payload = {
    inningsNumber,
    battingTeam: innings.battingTeam,
    bowlingTeam: innings.bowlingTeam,
    totalRuns: innings.runs,
    wickets: innings.wickets,
    overs: formatOvers(innings.legalBalls),
    extras: innings.extras,
    topBatters,
    topBowlers,
  };

  try {
    const raw = await generateGeminiJson<unknown>({
      systemInstruction: SUMMARY_SYSTEM_INSTRUCTION,
      prompt: `Summarize this completed innings into 3 highlights:\n${JSON.stringify(payload)}`,
      timeoutMs: 12000,
      temperature: 0.2,
      models: getCommentaryModelPool(),
    });

    const parsed = inningsSummaryOutputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid innings summary format from AI');
    }

    await prisma.innings.update({
      where: { id: innings.id },
      data: {
        summaryStatus: 'GENERATED',
        summaryHighlights: parsed.data.highlights,
      },
    });

    await publishMatchEvent({
      type: 'innings_summary',
      matchId,
      cycle,
      inningsNumber,
      battingTeam: innings.battingTeam,
      runs: innings.runs,
      wickets: innings.wickets,
      overs: formatOvers(innings.legalBalls),
      summaryStatus: 'GENERATED',
      highlights: parsed.data.highlights,
    });
  } catch (err) {
    logger.warn('Failed to generate innings AI summary', {
      matchId,
      cycle,
      inningsNumber,
      error: err instanceof Error ? err.message : String(err),
    });
    await prisma.innings.update({
      where: { id: innings.id },
      data: { summaryStatus: 'FAILED' },
    });
  }
}

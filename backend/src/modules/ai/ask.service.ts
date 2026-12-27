import { isGeminiConfigured } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../middleware/errorHandler';
import { calculateRunRate, formatOvers, getShortBallLabel } from '../matches/cricket.engine';
import { askOutputSchema } from './ai.schema';
import { generateGeminiJson, getInteractiveModelPool } from './gemini.client';

const ASK_SYSTEM_INSTRUCTION = `You are Krikbuzz Live's match Q&A assistant.
You receive a user's question and a JSON object containing AUTHORITATIVE, VERIFIED match data computed directly from PostgreSQL.

CRITICAL GUARDRAILS:
1. Answer ONLY using facts, player names, and numbers present in the supplied JSON data.
2. NEVER perform independent guesswork, invent player stats, extrapolate future events, or cite external cricket trivia.
3. If the question cannot be answered with certainty from the provided JSON data (e.g., missing player, unplayed over, external/career stats, weather, predictions, unrelated topics), set "supported": false and clearly state: "The available live match data is insufficient to answer that question."
4. Keep answers concise, clear, and accurate to the exact numbers in the JSON.

Respond ONLY with valid JSON:
{
  "answer": string,
  "supported": boolean
}`;

export async function askMatchQuestion(matchId: string, question: string): Promise<{
  answer: string;
  supported: boolean;
  grounded: boolean;
}> {
  if (!isGeminiConfigured()) {
    throw new AppError(
      503,
      'Ask the Match AI is unavailable because GEMINI_API_KEY is not configured.',
      'AI_NOT_CONFIGURED',
    );
  }

  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  const [inningsRows, playerStats, cycleBalls] = await Promise.all([
    prisma.innings.findMany({
      where: { matchId, cycle: match.currentCycle },
      orderBy: { inningsNumber: 'asc' },
    }),
    prisma.matchPlayerStat.findMany({
      where: { matchId, cycle: match.currentCycle },
      include: { player: true },
    }),
    prisma.ball.findMany({
      where: { matchId, cycle: match.currentCycle },
      orderBy: { seq: 'asc' },
    }),
  ]);

  const activeInnings =
    inningsRows.find((i) => i.inningsNumber === match.currentInnings) ?? inningsRows[inningsRows.length - 1] ?? null;

  // Authoritative computed batting stats
  const battingStats = playerStats
    .filter((s) => s.ballsFaced > 0 || s.runsScored > 0 || s.isOut)
    .map((s) => ({
      innings: s.inningsNumber,
      name: s.player.name,
      team: s.player.team,
      runs: s.runsScored,
      balls: s.ballsFaced,
      fours: s.fours,
      sixes: s.sixes,
      strikeRate: s.ballsFaced > 0 ? Number(((s.runsScored * 100) / s.ballsFaced).toFixed(1)) : 0,
      isOut: s.isOut,
      dismissal: s.dismissalText,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  // Authoritative computed bowling stats
  const bowlingStats = playerStats
    .filter((s) => s.oversBowledBalls > 0 || s.runsConceded > 0 || s.wicketsTaken > 0)
    .map((s) => ({
      innings: s.inningsNumber,
      name: s.player.name,
      team: s.player.team,
      overs: formatOvers(s.oversBowledBalls),
      legalBallsBowled: s.oversBowledBalls,
      runsConceded: s.runsConceded,
      wickets: s.wicketsTaken,
      economy: s.oversBowledBalls > 0 ? Number(((s.runsConceded * 6) / s.oversBowledBalls).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);

  // Authoritative computed over-by-over summary
  const overMap = new Map<
    string,
    {
      innings: number;
      over: number;
      battingTeam: string;
      runsInOver: number;
      wicketsInOver: number;
      deliveries: string[];
      bowlers: Set<string>;
    }
  >();

  for (const ball of cycleBalls) {
    const key = `${ball.innings}-${ball.over}`;
    const entry = overMap.get(key) ?? {
      innings: ball.innings,
      over: ball.over,
      battingTeam: ball.battingTeam,
      runsInOver: 0,
      wicketsInOver: 0,
      deliveries: [],
      bowlers: new Set<string>(),
    };
    entry.runsInOver += ball.totalRuns;
    if (ball.isWicket) {
      entry.wicketsInOver += 1;
    }
    entry.deliveries.push(
      getShortBallLabel({
        extraType: ball.extraType,
        isWicket: ball.isWicket,
        totalRuns: ball.totalRuns,
        runsOffBat: ball.runsOffBat,
      }),
    );
    entry.bowlers.add(ball.bowlerName);
    overMap.set(key, entry);
  }

  const overSummaries = Array.from(overMap.values()).map((o) => ({
    innings: o.innings,
    over: o.over,
    battingTeam: o.battingTeam,
    runsInOver: o.runsInOver,
    wicketsInOver: o.wicketsInOver,
    bowlers: Array.from(o.bowlers),
    deliveries: o.deliveries,
  }));

  const totalLegalBallsPlayed = inningsRows.reduce((sum, i) => sum + i.legalBalls, 0);
  const totalDeliveriesPlayed = cycleBalls.length;
  const totalWicketsFallen = inningsRows.reduce((sum, i) => sum + i.wickets, 0);

  const topScorer = battingStats[0] ?? null;
  const topWicketTaker = bowlingStats[0] ?? null;
  const lastOver = overSummaries[overSummaries.length - 1] ?? null;
  const lastCompletedOver =
    overSummaries
      .slice()
      .reverse()
      .find((o) => {
        const ballsInOver = cycleBalls.filter((b) => b.innings === o.innings && b.over === o.over && b.isLegal);
        return ballsInOver.length >= 6;
      }) ?? lastOver;

  const verifiedContext = {
    match: {
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      venue: match.venue,
      status: match.status,
      maxOversPerInnings: match.maxOvers,
      currentInnings: match.currentInnings,
      battingTeam: match.battingTeam,
      bowlingTeam: match.bowlingTeam,
      targetRuns: match.targetRuns,
      winner: match.winner,
      resultText: match.resultText,
    },
    aggregates: {
      totalLegalBallsPlayed,
      totalDeliveriesPlayedIncludingExtras: totalDeliveriesPlayed,
      totalWicketsFallenAcrossMatch: totalWicketsFallen,
      currentInningsRuns: activeInnings?.runs ?? 0,
      currentInningsWickets: activeInnings?.wickets ?? 0,
      currentInningsOvers: activeInnings ? formatOvers(activeInnings.legalBalls) : '0.0',
      currentInningsRunRate: activeInnings ? calculateRunRate(activeInnings.runs, activeInnings.legalBalls) : 0,
      topScorerOverall: topScorer,
      topWicketTakerOverall: topWicketTaker,
      mostRecentOver: lastOver,
      lastCompletedOver,
    },
    inningsSummaries: inningsRows.map((i) => ({
      inningsNumber: i.inningsNumber,
      battingTeam: i.battingTeam,
      bowlingTeam: i.bowlingTeam,
      runs: i.runs,
      wickets: i.wickets,
      overs: formatOvers(i.legalBalls),
      legalBalls: i.legalBalls,
      runRate: calculateRunRate(i.runs, i.legalBalls),
      extras: i.extras,
      completed: i.completed,
    })),
    battingStats,
    bowlingStats,
    overByOver: overSummaries,
  };

  const raw = await generateGeminiJson<unknown>({
    systemInstruction: ASK_SYSTEM_INSTRUCTION,
    prompt: `Verified Match Data:\n${JSON.stringify(verifiedContext)}\n\nUser Question: ${question}`,
    timeoutMs: 12000,
    temperature: 0,
    models: getInteractiveModelPool(),
  });

  const parsed = askOutputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(503, 'AI returned an invalid answer format', 'AI_INVALID_OUTPUT');
  }

  return {
    answer: parsed.data.answer,
    supported: parsed.data.supported,
    grounded: true,
  };
}

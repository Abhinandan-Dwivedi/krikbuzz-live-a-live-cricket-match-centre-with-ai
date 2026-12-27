import { ExtraType, MatchStatus, Prisma } from '@prisma/client';
import crypto from 'crypto';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { prisma } from '../../lib/prisma';
import { getRedisCommandClient } from '../../lib/redis';
import { AppError } from '../../middleware/errorHandler';
import { enqueueBallCommentary, enqueueInningsSummary } from '../ai/commentary.queue';
import { scoreCompletedOver } from '../predictions/predictions.service';
import { publishMatchEvent } from '../ws/ws.server';
import { ScoreSnapshot, SerializedBall } from '../ws/ws.types';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  generateRealisticDelivery,
  getShortBallLabel,
} from './cricket.engine';
import { serializeBall } from './matches.service';

const INSTANCE_ID = crypto.randomUUID();
const localBusyLocks = new Set<string>();
let simulatorTimer: NodeJS.Timeout | null = null;
let simulatorRunning = false;

export const DEMO_TEAM_A_PLAYERS = [
  { name: 'Rohit Verma', role: 'BATTER', battingOrder: 1 },
  { name: 'Ishan Patel', role: 'BATTER', battingOrder: 2 },
  { name: 'Surya Nair', role: 'BATTER', battingOrder: 3 },
  { name: 'Tilak Deshmukh', role: 'BATTER', battingOrder: 4 },
  { name: 'Hardik Rao', role: 'ALL_ROUNDER', battingOrder: 5 },
  { name: 'Naman Joshi', role: 'ALL_ROUNDER', battingOrder: 6 },
  { name: 'Krunal Kulkarni', role: 'ALL_ROUNDER', battingOrder: 7 },
  { name: 'Deepak Chahar', role: 'BOWLER', battingOrder: 8 },
  { name: 'Jasprit Mehta', role: 'BOWLER', battingOrder: 9 },
  { name: 'Piyush Iyer', role: 'BOWLER', battingOrder: 10 },
  { name: 'Akash Tiwari', role: 'BOWLER', battingOrder: 11 },
];

export const DEMO_TEAM_B_PLAYERS = [
  { name: 'Virat Kapoor', role: 'BATTER', battingOrder: 1 },
  { name: 'Faf Menon', role: 'BATTER', battingOrder: 2 },
  { name: 'Rajat Bansal', role: 'BATTER', battingOrder: 3 },
  { name: 'Glenn Thakur', role: 'ALL_ROUNDER', battingOrder: 4 },
  { name: 'Dinesh Hegde', role: 'BATTER', battingOrder: 5 },
  { name: 'Mahipal Shetty', role: 'ALL_ROUNDER', battingOrder: 6 },
  { name: 'Swapnil Gowda', role: 'ALL_ROUNDER', battingOrder: 7 },
  { name: 'Mohammed Siraj', role: 'BOWLER', battingOrder: 8 },
  { name: 'Yash Dayal', role: 'BOWLER', battingOrder: 9 },
  { name: 'Lockie Bhatia', role: 'BOWLER', battingOrder: 10 },
  { name: 'Karn Sharma', role: 'BOWLER', battingOrder: 11 },
];

export async function ensureDemoMatchSeeded(): Promise<void> {
  const matchId = env.SIMULATOR_MATCH_ID || 'demo';

  const existing = await prisma.match.findUnique({ where: { id: matchId } });
  if (!existing) {
    await prisma.$transaction(async (tx) => {
      const teamA = 'Mumbai Mavericks';
      const teamB = 'Bengaluru Blasters';

      await tx.match.create({
        data: {
          id: matchId,
          title: 'Mumbai Mavericks vs Bengaluru Blasters — T10 Live',
          teamA,
          teamB,
          teamAShort: 'MUM',
          teamBShort: 'BLR',
          venue: 'Wankhede Stadium, Mumbai',
          status: MatchStatus.LIVE,
          maxOvers: 10,
          currentCycle: 1,
          currentInnings: 1,
          lastSeq: 0,
          battingTeam: teamA,
          bowlingTeam: teamB,
        },
      });

      const playerInputs = [
        ...DEMO_TEAM_A_PLAYERS.map((p) => ({ ...p, matchId, team: teamA })),
        ...DEMO_TEAM_B_PLAYERS.map((p) => ({ ...p, matchId, team: teamB })),
      ];

      await tx.player.createMany({ data: playerInputs });
      const createdPlayers = await tx.player.findMany({ where: { matchId } });

      await tx.innings.create({
        data: {
          matchId,
          cycle: 1,
          inningsNumber: 1,
          battingTeam: teamA,
          bowlingTeam: teamB,
        },
      });

      await tx.matchPlayerStat.createMany({
        data: createdPlayers.map((p) => ({
          matchId,
          cycle: 1,
          inningsNumber: 1,
          playerId: p.id,
        })),
      });
    });

    logger.info('Seeded demo match and squads', { matchId });
  }
}

async function acquireDistributedSimulatorLock(matchId: string): Promise<boolean> {
  const redis = getRedisCommandClient();
  if (!redis) {
    return true;
  }

  const key = `krikbuzz:simulator:lock:${matchId}`;
  const ttlMs = Math.max(env.SIMULATOR_INTERVAL_MS * 2, 6000);

  try {
    // Check if we already hold the lock or acquire if free
    const currentOwner = await redis.get(key);
    if (currentOwner === INSTANCE_ID) {
      await redis.pexpire(key, ttlMs);
      return true;
    }

    const acquired = await redis.set(key, INSTANCE_ID, 'PX', ttlMs, 'NX');
    return acquired === 'OK';
  } catch (err) {
    logger.warn('Redis distributed lock check failed; skipping tick safely', {
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

function didStrikeRotateOnDelivery(
  extraType: ExtraType,
  runsOffBat: number,
  extraRuns: number,
): boolean {
  if (extraType === ExtraType.WIDE) {
    return Math.max(0, extraRuns - 1) % 2 === 1;
  }
  if (extraType === ExtraType.BYE || extraType === ExtraType.LEG_BYE) {
    return extraRuns % 2 === 1;
  }
  return runsOffBat % 2 === 1;
}

export async function simulateNextBall(matchId: string): Promise<SerializedBall> {
  if (localBusyLocks.has(matchId)) {
    throw new AppError(409, 'Simulation tick already in progress for this match', 'SIMULATION_BUSY');
  }
  localBusyLocks.add(matchId);

  try {
    const outcome = await prisma.$transaction(
      async (tx) => {
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match) {
          throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
        }

        let activeCycle = match.currentCycle;
        let activeInningsNum = match.currentInnings;
        let activeBattingTeam = match.battingTeam;
        let activeBowlingTeam = match.bowlingTeam;
        let targetRuns = match.targetRuns;

        const needsNewCycle = match.status === MatchStatus.COMPLETED;
        const needsNewInnings2 = match.status === MatchStatus.INNINGS_BREAK;
        const allPlayers =
          needsNewCycle || needsNewInnings2
            ? await tx.player.findMany({
                where: { matchId },
                orderBy: { battingOrder: 'asc' },
              })
            : [];

        // If previous cycle completed, start next cycle seamlessly while keeping seq monotonic
        if (needsNewCycle) {
          activeCycle = match.currentCycle + 1;
          activeInningsNum = 1;
          activeBattingTeam = match.teamA;
          activeBowlingTeam = match.teamB;
          targetRuns = null;

          await tx.match.update({
            where: { id: matchId },
            data: {
              currentCycle: activeCycle,
              currentInnings: 1,
              status: MatchStatus.LIVE,
              battingTeam: activeBattingTeam,
              bowlingTeam: activeBowlingTeam,
              targetRuns: null,
              winner: null,
              resultText: null,
            },
          });

          await tx.innings.create({
            data: {
              matchId,
              cycle: activeCycle,
              inningsNumber: 1,
              battingTeam: activeBattingTeam,
              bowlingTeam: activeBowlingTeam,
            },
          });

          await tx.matchPlayerStat.createMany({
            data: allPlayers.map((p) => ({
              matchId,
              cycle: activeCycle,
              inningsNumber: 1,
              playerId: p.id,
            })),
          });
        } else if (needsNewInnings2) {
          // Transition seamlessly into Innings 2
          activeInningsNum = 2;
          activeBattingTeam = match.teamB;
          activeBowlingTeam = match.teamA;

          await tx.match.update({
            where: { id: matchId },
            data: {
              currentInnings: 2,
              status: MatchStatus.LIVE,
              battingTeam: activeBattingTeam,
              bowlingTeam: activeBowlingTeam,
            },
          });

          const existingInn2 = await tx.innings.findUnique({
            where: {
              matchId_cycle_inningsNumber: {
                matchId,
                cycle: activeCycle,
                inningsNumber: 2,
              },
            },
          });

          if (!existingInn2) {
            await tx.innings.create({
              data: {
                matchId,
                cycle: activeCycle,
                inningsNumber: 2,
                battingTeam: activeBattingTeam,
                bowlingTeam: activeBowlingTeam,
              },
            });

            await tx.matchPlayerStat.createMany({
              data: allPlayers.map((p) => ({
                matchId,
                cycle: activeCycle,
                inningsNumber: 2,
                playerId: p.id,
              })),
            });
          }
        }

        const [existingInningsRow, statsRows, lastInningsBall] = await Promise.all([
          tx.innings.findUnique({
            where: {
              matchId_cycle_inningsNumber: {
                matchId,
                cycle: activeCycle,
                inningsNumber: activeInningsNum,
              },
            },
          }),
          tx.matchPlayerStat.findMany({
            where: { matchId, cycle: activeCycle, inningsNumber: activeInningsNum },
            include: { player: true },
            orderBy: { player: { battingOrder: 'asc' } },
          }),
          tx.ball.findFirst({
            where: { matchId, cycle: activeCycle, innings: activeInningsNum },
            orderBy: { seq: 'desc' },
          }),
        ]);

        const inningsRow =
          existingInningsRow ??
          (await tx.innings.create({
            data: {
              matchId,
              cycle: activeCycle,
              inningsNumber: activeInningsNum,
              battingTeam: activeBattingTeam,
              bowlingTeam: activeBowlingTeam,
            },
          }));

        const battingStats = statsRows.filter((s) => s.player.team === activeBattingTeam);
        const bowlingPool = statsRows
          .filter((s) => s.player.team === activeBowlingTeam)
          .sort((a, b) => b.player.battingOrder - a.player.battingOrder)
          .slice(0, 5);

        const legalBallsBefore = inningsRow.legalBalls;
        const currentOver = Math.floor(legalBallsBefore / 6) + 1;

        // Reconstruct active striker, nonStriker, and bowler deterministically from persisted state
        let strikerStat = battingStats[0]!;
        let nonStrikerStat = battingStats[1]!;
        let bowlerStat = bowlingPool[(currentOver - 1) % bowlingPool.length]!;

        if (lastInningsBall) {
          const prevStriker = battingStats.find((s) => s.player.name === lastInningsBall.strikerName);
          const prevNonStriker = battingStats.find((s) => s.player.name === lastInningsBall.nonStrikerName);

          if (prevStriker && prevNonStriker) {
            strikerStat = prevStriker;
            nonStrikerStat = prevNonStriker;

            // If previous ball was a wicket, bring in the next undefeated batter
            if (lastInningsBall.isWicket) {
              const incoming = battingStats.find(
                (s) =>
                  !s.isOut &&
                  s.player.name !== lastInningsBall.strikerName &&
                  s.player.name !== lastInningsBall.nonStrikerName,
              );
              if (incoming) {
                if (lastInningsBall.dismissedPlayer === prevStriker.player.name) {
                  strikerStat = incoming;
                } else {
                  nonStrikerStat = incoming;
                }
              }
            }

            // Rotate strike if runs rotated on last delivery
            if (
              didStrikeRotateOnDelivery(
                lastInningsBall.extraType,
                lastInningsBall.runsOffBat,
                lastInningsBall.extraRuns,
              )
            ) {
              const tmp = strikerStat;
              strikerStat = nonStrikerStat;
              nonStrikerStat = tmp;
            }

            // Rotate strike at end of completed over
            if (lastInningsBall.isLegal && legalBallsBefore > 0 && legalBallsBefore % 6 === 0) {
              const tmp = strikerStat;
              strikerStat = nonStrikerStat;
              nonStrikerStat = tmp;
            }
          }
        }

        const nextSeq = match.lastSeq + 1;
        const delivery = generateRealisticDelivery(nextSeq * 37 + activeCycle * 13, {
          wickets: inningsRow.wickets,
          over: currentOver,
        });

        const legalBallsAfter = legalBallsBefore + (delivery.isLegal ? 1 : 0);
        const runsAfter = inningsRow.runs + delivery.totalRuns;
        const wicketsAfter = inningsRow.wickets + (delivery.isWicket ? 1 : 0);
        const extrasAfter = inningsRow.extras + delivery.extraRuns;

        const existingDeliveriesInOver = await tx.ball.findMany({
          where: { matchId, cycle: activeCycle, innings: activeInningsNum, over: currentOver },
          orderBy: { seq: 'asc' },
        });

        const deliveryNumber = existingDeliveriesInOver.length + 1;
        const ballInOver = delivery.isLegal
          ? ((legalBallsAfter - 1) % 6) + 1
          : (legalBallsBefore % 6) + 1;

        // Check over / innings / match completion
        const overCompleted = delivery.isLegal && legalBallsAfter % 6 === 0;
        const innings1Ended =
          activeInningsNum === 1 && (wicketsAfter >= 10 || legalBallsAfter >= match.maxOvers * 6);
        const innings2Won =
          activeInningsNum === 2 && targetRuns !== null && runsAfter >= targetRuns;
        const innings2AllDone =
          activeInningsNum === 2 &&
          (innings2Won || wicketsAfter >= 10 || legalBallsAfter >= match.maxOvers * 6);
        const inningsEnded = innings1Ended || innings2AllDone;

        let nextMatchStatus: MatchStatus = MatchStatus.LIVE;
        let nextTargetRuns = targetRuns;
        let winner: string | null = null;
        let resultText: string | null = null;

        if (innings1Ended) {
          nextMatchStatus = MatchStatus.INNINGS_BREAK;
          nextTargetRuns = runsAfter + 1;
        } else if (innings2AllDone) {
          nextMatchStatus = MatchStatus.COMPLETED;
          if (targetRuns !== null && runsAfter >= targetRuns) {
            const wicketsRemaining = 10 - wicketsAfter;
            winner = activeBattingTeam;
            resultText = `${activeBattingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
          } else if (targetRuns !== null && runsAfter === targetRuns - 1) {
            winner = 'TIE';
            resultText = 'Match Tied';
          } else {
            const margin = (targetRuns ?? runsAfter + 1) - 1 - runsAfter;
            winner = activeBowlingTeam;
            resultText = `${activeBowlingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
          }
        }

        // Update batter, bowler, innings, and match concurrently
        const batterCountsBall = delivery.extraType === ExtraType.NONE || delivery.extraType === ExtraType.NO_BALL;
        const bowlerConceded =
          delivery.extraType === ExtraType.BYE || delivery.extraType === ExtraType.LEG_BYE
            ? 0
            : delivery.totalRuns;
        const bowlerGetsWicket = delivery.isWicket && delivery.wicketType !== 'Run Out' ? 1 : 0;

        const [updatedStriker, updatedBowler] = await Promise.all([
          tx.matchPlayerStat.update({
            where: { id: strikerStat.id },
            data: {
              runsScored: { increment: delivery.runsOffBat },
              ballsFaced: { increment: batterCountsBall ? 1 : 0 },
              fours: { increment: delivery.runsOffBat === 4 ? 1 : 0 },
              sixes: { increment: delivery.runsOffBat === 6 ? 1 : 0 },
              isOut: delivery.isWicket ? true : strikerStat.isOut,
              dismissalText: delivery.isWicket
                ? `${delivery.wicketType ?? 'Out'} b ${bowlerStat.player.name}`
                : strikerStat.dismissalText,
            },
            include: { player: true },
          }),
          tx.matchPlayerStat.update({
            where: { id: bowlerStat.id },
            data: {
              oversBowledBalls: { increment: delivery.isLegal ? 1 : 0 },
              runsConceded: { increment: bowlerConceded },
              wicketsTaken: { increment: bowlerGetsWicket },
            },
            include: { player: true },
          }),
          tx.innings.update({
            where: { id: inningsRow.id },
            data: {
              runs: runsAfter,
              wickets: wicketsAfter,
              legalBalls: legalBallsAfter,
              extras: extrasAfter,
              completed: inningsEnded,
            },
          }),
          tx.match.update({
            where: { id: matchId },
            data: {
              lastSeq: nextSeq,
              status: nextMatchStatus,
              targetRuns: nextTargetRuns,
              winner,
              resultText,
            },
          }),
        ]);

        const currentOverBalls = [
          ...existingDeliveriesInOver.map((b) =>
            getShortBallLabel({
              extraType: b.extraType,
              isWicket: b.isWicket,
              totalRuns: b.totalRuns,
              runsOffBat: b.runsOffBat,
            }),
          ),
          delivery.label,
        ];

        const scoreSnapshot: ScoreSnapshot = {
          cycle: activeCycle,
          innings: activeInningsNum,
          battingTeam: activeBattingTeam,
          bowlingTeam: activeBowlingTeam,
          runs: runsAfter,
          wickets: wicketsAfter,
          legalBalls: legalBallsAfter,
          overs: formatOvers(legalBallsAfter),
          runRate: calculateRunRate(runsAfter, legalBallsAfter),
          targetRuns: nextTargetRuns,
          requiredRunRate: calculateRequiredRunRate(
            nextTargetRuns,
            runsAfter,
            legalBallsAfter,
            match.maxOvers,
          ),
          currentOver,
          currentOverBalls,
          striker: {
            name: updatedStriker.player.name,
            runs: updatedStriker.runsScored,
            balls: updatedStriker.ballsFaced,
          },
          nonStriker: {
            name: nonStrikerStat.player.name,
            runs: nonStrikerStat.runsScored,
            balls: nonStrikerStat.ballsFaced,
          },
          bowler: {
            name: updatedBowler.player.name,
            overs: formatOvers(updatedBowler.oversBowledBalls),
            runs: updatedBowler.runsConceded,
            wickets: updatedBowler.wicketsTaken,
          },
          status: nextMatchStatus,
          resultText,
        };

        const createdBall = await tx.ball.create({
          data: {
            matchId,
            cycle: activeCycle,
            seq: nextSeq,
            innings: activeInningsNum,
            over: currentOver,
            ballInOver,
            deliveryNumber,
            isLegal: delivery.isLegal,
            runsOffBat: delivery.runsOffBat,
            extraRuns: delivery.extraRuns,
            totalRuns: delivery.totalRuns,
            extraType: delivery.extraType,
            isWicket: delivery.isWicket,
            wicketType: delivery.wicketType,
            dismissedPlayer: delivery.isWicket ? updatedStriker.player.name : null,
            strikerName: updatedStriker.player.name,
            nonStrikerName: nonStrikerStat.player.name,
            bowlerName: updatedBowler.player.name,
            battingTeam: activeBattingTeam,
            bowlingTeam: activeBowlingTeam,
            commentary: null,
            commentaryStatus: 'PENDING',
            commentaryVersion: 0,
            scoreSnapshot: scoreSnapshot as unknown as Prisma.InputJsonValue,
          },
        });

        return {
          ball: serializeBall(createdBall),
          overCompleted: overCompleted || inningsEnded,
          inningsEnded,
          cycle: activeCycle,
          innings: activeInningsNum,
          over: currentOver,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000, maxWait: 10000 },
    );

    // Immediately broadcast ball event to all subscribed WebSocket clients (via Redis Pub/Sub or local)
    await publishMatchEvent({
      type: 'ball',
      seq: outcome.ball.seq,
      matchId: outcome.ball.matchId,
      ball: outcome.ball,
    });

    // Score predictions when over completes (or innings ends mid-over)
    if (outcome.overCompleted) {
      await scoreCompletedOver(matchId, outcome.cycle, outcome.innings, outcome.over);
    }

    // Async non-blocking AI commentary & innings summary
    enqueueBallCommentary(outcome.ball, 0);
    if (outcome.inningsEnded) {
      enqueueInningsSummary(matchId, outcome.cycle, outcome.innings);
    }

    return outcome.ball;
  } finally {
    localBusyLocks.delete(matchId);
  }
}

export async function resetMatchSimulation(matchId: string): Promise<void> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`, 'MATCH_NOT_FOUND');
  }

  await prisma.$transaction(async (tx) => {
    const nextCycle = match.currentCycle + 1;
    const players = await tx.player.findMany({ where: { matchId } });

    await tx.match.update({
      where: { id: matchId },
      data: {
        currentCycle: nextCycle,
        currentInnings: 1,
        status: MatchStatus.LIVE,
        battingTeam: match.teamA,
        bowlingTeam: match.teamB,
        targetRuns: null,
        winner: null,
        resultText: null,
      },
    });

    await tx.innings.create({
      data: {
        matchId,
        cycle: nextCycle,
        inningsNumber: 1,
        battingTeam: match.teamA,
        bowlingTeam: match.teamB,
      },
    });

    await tx.matchPlayerStat.createMany({
      data: players.map((p) => ({
        matchId,
        cycle: nextCycle,
        inningsNumber: 1,
        playerId: p.id,
      })),
    });
  });
}

async function runSimulatorTick(): Promise<void> {
  const matchId = env.SIMULATOR_MATCH_ID || 'demo';
  if (localBusyLocks.has(matchId)) {
    return;
  }
  const hasLock = await acquireDistributedSimulatorLock(matchId);
  if (!hasLock) {
    return;
  }

  try {
    const ball = await simulateNextBall(matchId);
    logger.debug('Simulated ball', {
      matchId,
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ballInOver: ball.ballInOver,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
    });
  } catch (err) {
    logger.error('Simulator tick failed', {
      matchId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function startSimulator(): Promise<void> {
  await ensureDemoMatchSeeded();

  if (!env.SIMULATOR_ENABLED) {
    logger.info('Ball simulator disabled via SIMULATOR_ENABLED=false');
    return;
  }

  if (simulatorRunning) {
    return;
  }

  simulatorRunning = true;
  logger.info('Starting continuous ball simulator', {
    matchId: env.SIMULATOR_MATCH_ID,
    intervalMs: env.SIMULATOR_INTERVAL_MS,
    instanceId: INSTANCE_ID,
  });

  // Fire initial tick promptly so demo match is immediately active
  void runSimulatorTick();
  simulatorTimer = setInterval(() => {
    void runSimulatorTick();
  }, env.SIMULATOR_INTERVAL_MS);
}

export function stopSimulator(): void {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
  simulatorRunning = false;
  logger.info('Ball simulator stopped');
}

export function isSimulatorRunning(): boolean {
  return simulatorRunning;
}

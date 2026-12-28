import { Role } from '@prisma/client';
import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateBody, validateQuery } from '../../middleware/validate';
import { ballsQuerySchema, simulateBodySchema } from './matches.schema';
import { touchMatchActivity } from './matchActivity';
import { getBallsSince, getMatchDetails, listMatches } from './matches.service';
import {
  isSimulatorRunning,
  resetMatchSimulation,
  simulateNextBall,
  startSimulator,
  stopSimulator,
} from './simulator.service';

export const matchesRouter = Router();

matchesRouter.get('/', async (_req, res, next) => {
  try {
    const matches = await listMatches();
    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id', async (req, res, next) => {
  try {
    const matchId = req.params.id as string;
    touchMatchActivity(matchId);
    const result = await getMatchDetails(matchId);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

matchesRouter.get('/:id/balls', validateQuery(ballsQuerySchema), async (req, res, next) => {
  try {
    const matchId = req.params.id as string;
    touchMatchActivity(matchId);
    const since = Number(req.query.since ?? 0);
    const result = await getBallsSince(matchId, since);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

matchesRouter.post(
  '/:id/simulate',
  requireAuth,
  requireRole(Role.ADMIN),
  validateBody(simulateBodySchema),
  async (req, res, next) => {
    try {
      const matchId = req.params.id as string;
      const action = req.body?.action ?? 'ball';

      if (action === 'start') {
        await startSimulator();
        res.status(200).json({ status: 'started', running: isSimulatorRunning() });
        return;
      }

      if (action === 'stop') {
        stopSimulator();
        res.status(200).json({ status: 'stopped', running: isSimulatorRunning() });
        return;
      }

      if (action === 'reset') {
        await resetMatchSimulation(matchId);
        const details = await getMatchDetails(matchId);
        res.status(200).json({ status: 'reset', match: details.match });
        return;
      }

      const ball = await simulateNextBall(matchId);
      res.status(201).json({ status: 'simulated', ball });
    } catch (err) {
      next(err);
    }
  },
);

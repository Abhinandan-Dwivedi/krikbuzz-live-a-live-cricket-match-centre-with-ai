import { Router } from 'express';
import { optionalAuth, requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { createPredictionSchema } from './predictions.schema';
import { createPrediction, getMatchLeaderboard, getUserPredictions } from './predictions.service';

export const predictionsRouter = Router({ mergeParams: true });

predictionsRouter.post(
  '/:id/predictions',
  requireAuth,
  validateBody(createPredictionSchema),
  async (req, res, next) => {
    try {
      const prediction = await createPrediction(req.params.id as string, req.user!.sub, req.body);
      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  },
);

predictionsRouter.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
  try {
    const predictions = await getUserPredictions(req.params.id as string, req.user!.sub);
    res.status(200).json({ predictions });
  } catch (err) {
    next(err);
  }
});

predictionsRouter.get('/:id/leaderboard', optionalAuth, async (req, res, next) => {
  try {
    const result = await getMatchLeaderboard(req.params.id as string, req.user?.sub);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

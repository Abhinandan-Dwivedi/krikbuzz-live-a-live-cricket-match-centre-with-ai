import { Router } from 'express';
import { optionalAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { askQuestionSchema } from '../ai/ai.schema';
import { askMatchQuestion } from '../ai/ask.service';

export const aiRouter = Router({ mergeParams: true });

aiRouter.post('/:id/ask', optionalAuth, validateBody(askQuestionSchema), async (req, res, next) => {
  try {
    const result = await askMatchQuestion(req.params.id as string, req.body.question);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

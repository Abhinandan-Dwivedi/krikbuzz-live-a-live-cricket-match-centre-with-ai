import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { createChatSchema } from './chat.schema';
import { getMatchChatHistory, postChatMessage } from './chat.service';

export const chatRouter = Router({ mergeParams: true });

chatRouter.get('/:id/chat', async (req, res, next) => {
  try {
    const messages = await getMatchChatHistory(req.params.id as string);
    res.status(200).json({ messages });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/:id/chat', requireAuth, validateBody(createChatSchema), async (req, res, next) => {
  try {
    const message = await postChatMessage(req.params.id as string, req.user!.sub, req.body.text);
    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
});

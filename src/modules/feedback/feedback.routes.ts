import { Router } from 'express';

import { verifyAppCheckHandler } from '@/middlewares/verifyAppCheck.middleware.js';
import { verifyAuthTokenHandler } from '@/middlewares/verifyAuthToken.middleware.js';
import * as feedbackController from './feedback.controller.js';

const router = Router();
router.use(verifyAuthTokenHandler);
router.post('/', verifyAppCheckHandler, feedbackController.createFeedback);

export default router;

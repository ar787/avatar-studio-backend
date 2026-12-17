import { Router } from 'express';
import multer from 'multer';
import * as avatarController from './avatars.controller.js';
import { verifyAuthTokenHandler } from '@/middlewares/verifyAuthToken.middleware.js';
import { verifyAppCheckHandler } from '@/middlewares/verifyAppCheck.middleware.js';
const router = Router();
const upload = multer({ limits: { fileSize: 3 * 1024 * 1024 } });
router.get('/', avatarController.getAllPublicAvatars);

router.use(verifyAuthTokenHandler);
router.post('/', verifyAppCheckHandler, avatarController.generatedImages);

router.get('/library', avatarController.getGeneratedAvatars);
router.post('/library/:avatarId/report', avatarController.reportAvatar);

router.get(
  '/library/:filename/download',
  avatarController.downloadAvatarFromLibrary,
);
router.get('/:filename/download', avatarController.downloadAvatar);

router.post(
  '/save-edited',
  upload.single('file'),
  avatarController.saveEditedAvatar,
);
export default router;

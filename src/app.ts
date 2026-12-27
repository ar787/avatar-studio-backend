import express from 'express';
import avatarRoutes from '@/modules/avatars/avatars.routes.js';
import authRoutes from '@/modules/auth/auth.routes.js';
import userRoutes from '@/modules/users/user.routes.js';
import albumsRoutes from '@/modules/albums/albums.routes.js';
import {
  artworkJobsRouter,
  artworksRouter,
} from '@/modules/artworks/artworks.routes.js';
import docsRoutes from '@/modules/docs/docs.routes.js';
import feedbackRoutes from '@/modules/feedback/feedback.routes.js';
import {
  purchasesRouter,
  webhooksRouter,
} from '@/modules/purchases/purchases.routes.js';
import { errorHandler } from '@/middlewares/error.middleware.js';

const app = express();

app.disable('x-powered-by');

app.use(express.json());
app.use('/api/docs', docsRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/albums', albumsRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/avatars', avatarRoutes);
app.use('/api/v1/artworks', artworksRouter);
app.use('/api/v1/internal/artworks', artworkJobsRouter);
app.use('/api/v1/feedback', feedbackRoutes);
app.use('/api/v1/purchases', purchasesRouter);
app.use('/api/v1/webhooks', webhooksRouter);
app.use(errorHandler);

export default app;

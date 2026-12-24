import { getFunctions } from 'firebase-admin/functions';

import config from '@/config/config.js';
import type { ArtworkJob } from '../types.js';
import { runArtworkJob } from './artwork-job.service.js';

/** Cloud Tasks waits this long for `/internal/artworks/run`. */
const DEADLINE_SECONDS = 600;

/**
 * Starts the work on a queued artwork and returns before it is done. In
 * `tasks` mode, Cloud Tasks calls this service back, so the work runs inside
 * its own request and does not depend on the app or on the 60-second limit
 * of Firebase Hosting.
 */
export const startArtworkJob = async (job: ArtworkJob): Promise<void> => {
  if (config.artworkJobs === 'inline') {
    void runArtworkJob(job).catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[artworks] job failed', { ...job, error: String(error) });
    });
    return;
  }

  if (!config.artworkTasksUrl || !config.artworkTasksServiceAccount) {
    throw new Error(
      'ARTWORK_TASKS_URL and ARTWORK_TASKS_SERVICE_ACCOUNT are required',
    );
  }
  await getFunctions()
    .taskQueue<ArtworkJob>(
      `locations/${config.artworkTasksLocation}/functions/${config.artworkTasksQueue}`,
    )
    .enqueue(job, {
      uri: config.artworkTasksUrl,
      dispatchDeadlineSeconds: DEADLINE_SECONDS,
    });
};

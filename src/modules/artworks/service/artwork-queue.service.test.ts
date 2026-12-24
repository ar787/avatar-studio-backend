import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockTaskQueue = vi.hoisted(() => vi.fn());
const mockEnqueue = vi.hoisted(() => vi.fn());
const mockRunArtworkJob = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);
const mockConfig = vi.hoisted(() => ({
  artworkJobs: 'tasks',
  artworkTasksQueue: 'artworks',
  artworkTasksLocation: 'europe-west1',
  artworkTasksUrl: '',
  artworkTasksServiceAccount: '',
}));

vi.mock('@/config/config.js', () => ({ default: mockConfig }));
vi.mock('firebase-admin/functions', () => ({
  getFunctions: () => ({ taskQueue: mockTaskQueue }),
}));
vi.mock('./artwork-job.service.js', () => ({
  runArtworkJob: mockRunArtworkJob,
}));

import { startArtworkJob } from './artwork-queue.service.js';

const JOB = { userId: 'user-123', artworkId: 'art-1' };

beforeEach(() => {
  vi.clearAllMocks();
  mockTaskQueue.mockReturnValue({ enqueue: mockEnqueue });
  mockEnqueue.mockResolvedValue(undefined);
  mockRunArtworkJob.mockResolvedValue(undefined);
  mockConfig.artworkJobs = 'tasks';
  mockConfig.artworkTasksUrl = 'https://backend.example.com/run';
  mockConfig.artworkTasksServiceAccount = 'tasks@example.com';
});

describe('startArtworkJob', () => {
  it('gives the job to Cloud Tasks', async () => {
    await startArtworkJob(JOB);

    expect(mockTaskQueue).toHaveBeenCalledWith(
      'locations/europe-west1/functions/artworks',
    );
    expect(mockEnqueue).toHaveBeenCalledWith(JOB, {
      uri: 'https://backend.example.com/run',
      dispatchDeadlineSeconds: 600,
    });
    expect(mockRunArtworkJob).not.toHaveBeenCalled();
  });

  it('fails when Cloud Tasks does not take the job', async () => {
    mockEnqueue.mockRejectedValue(new Error('queue not found'));

    await expect(startArtworkJob(JOB)).rejects.toThrow('queue not found');
  });

  it.each(['artworkTasksUrl', 'artworkTasksServiceAccount'] as const)(
    'fails when %s is not set',
    async (setting) => {
      mockConfig[setting] = '';

      await expect(startArtworkJob(JOB)).rejects.toThrow('are required');
      expect(mockEnqueue).not.toHaveBeenCalled();
    },
  );

  it('runs the job in this process in inline mode and does not wait', async () => {
    mockConfig.artworkJobs = 'inline';
    mockRunArtworkJob.mockReturnValue(new Promise(() => undefined));

    await startArtworkJob(JOB);

    expect(mockRunArtworkJob).toHaveBeenCalledWith(JOB);
    expect(mockTaskQueue).not.toHaveBeenCalled();
  });

  it('logs an inline job that fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockConfig.artworkJobs = 'inline';
    mockRunArtworkJob.mockRejectedValue(new Error('no database'));

    await startArtworkJob(JOB);
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
  });
});

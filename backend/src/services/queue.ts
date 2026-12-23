import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env';
import { parseDocument } from '../modules/ingestion/parsers/parser.factory';
import { processTextIngestion } from '../modules/ingestion/ingestion.service';
import { prisma } from '../utils/prisma';
import { logger } from '../utils/logger';
import { downloadFile } from './fileStorage';
import { notifyDocumentStatus } from './notifications';

export type FileIngestionJob = {
  documentId: string;
  userId: string;
  /** Where the uploaded file is stored; the worker downloads it from there. */
  s3Key?: string;
  /**
   * Legacy: file bytes embedded in the job. BullMQ stores job data as JSON,
   * so a Buffer arrives in the worker as { type: 'Buffer', data: [...] }.
   */
  buffer?: Buffer | { type: 'Buffer'; data: number[] };
  /** File bytes as base64, used when object storage was unavailable at upload. */
  fileBase64?: string;
  mimetype: string;
  filename: string;
};

export async function loadFileBytes(job: FileIngestionJob): Promise<Buffer> {
  if (job.buffer) {
    return Buffer.isBuffer(job.buffer) ? job.buffer : Buffer.from(job.buffer.data);
  }
  if (job.fileBase64) return Buffer.from(job.fileBase64, 'base64');
  if (job.s3Key) return downloadFile(job.s3Key);
  throw new Error('Ingestion job has neither a stored file key nor file data');
}

type UrlIngestionJob = {
  documentId: string;
  userId: string;
  text: string;
  mimetype: string;
  filename: string;
  isUrl: true;
};

type IngestionJobData = FileIngestionJob | UrlIngestionJob;
type DeadLetterJobData = IngestionJobData & {
  failedReason: string;
  failedAt: string;
  attemptsMade: number;
};

const queueName = 'ingestion';
const deadLetterQueueName = 'ingestion-dead-letter';
const allowInlineFallback =
  env.NODE_ENV !== 'production' || process.env.QUEUE_INLINE_FALLBACK === 'true';
const ingestionJobOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential' as const,
    delay: 5000,
  },
  removeOnComplete: true,
  removeOnFail: false,
};

let connection: IORedis | null = null;
let producerConnection: IORedis | null = null;
let queue: Queue<IngestionJobData> | null = null;
let deadLetterQueue: Queue<DeadLetterJobData> | null = null;

function getConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
  }
  return connection;
}

// The worker's connection waits for Redis for ever, which is right for the
// worker but would leave uploads hanging, so adding jobs uses its own.
function getProducerConnection(): IORedis {
  if (!producerConnection) {
    producerConnection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
    producerConnection.on('error', (error) => logger.warn('Redis connection error', { error: error.message }));
  }
  return producerConnection;
}

const ADD_TIMEOUT_MS = 10_000;

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Queue did not respond in time')), ADD_TIMEOUT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function getQueue(): Queue<IngestionJobData> {
  if (!queue) {
    queue = new Queue<IngestionJobData>(queueName, { connection: getProducerConnection() });
    queue.on('error', (error) => logger.warn('Ingestion queue error', { error: error.message }));
  }
  return queue;
}

export function getDeadLetterQueue(): Queue<DeadLetterJobData> {
  if (!deadLetterQueue) {
    deadLetterQueue = new Queue<DeadLetterJobData>(deadLetterQueueName, { connection: getProducerConnection() });
    deadLetterQueue.on('error', (error) => logger.warn('Dead-letter queue error', { error: error.message }));
  }
  return deadLetterQueue;
}

/**
 * attemptsMade: earlier failed attempts of this job; maxAttempts: total allowed.
 * A failure with attempts left keeps the document PROCESSING ("Retrying…")
 * instead of flashing FAILED; only the final failure marks it FAILED and
 * notifies the user.
 */
export async function processIngestionData(name: string, data: IngestionJobData, attemptsMade: number = 0, maxAttempts: number = 1) {
  const { documentId, userId } = data;

  try {
    if (name === 'process-file') {
      const fileData = data as FileIngestionJob;
      const parsed = await parseDocument(await loadFileBytes(fileData), fileData.mimetype, fileData.filename);
      await processTextIngestion(userId, documentId, parsed.text, parsed.pageCount ?? 0, parsed.pages, {
        structure: parsed.structure,
        structuralMetadata: parsed.metadata,
      });
      return;
    }

    if (name === 'process-url') {
      const urlData = data as UrlIngestionJob;
      await processTextIngestion(userId, documentId, urlData.text);
      return;
    }

    throw new Error(`Unsupported ingestion job name: ${name}`);
  } catch (error: any) {
    const attempt = attemptsMade + 1;
    const isFinal = attempt >= maxAttempts;
    const reason = error?.message || 'Unknown error';
    logger.error(`Ingestion job failed for document ${documentId}`, { error: reason, attempt, maxAttempts });
    await prisma.document.update({
      where: { id: documentId },
      data: isFinal
        ? { status: 'FAILED', errorReason: reason, retryCount: attemptsMade, detailedStatus: null }
        : { status: 'PROCESSING', errorReason: reason, retryCount: attempt, detailedStatus: `Retrying (attempt ${attempt + 1} of ${maxAttempts})` },
    }).catch(() => {});
    if (isFinal) await notifyDocumentStatus(documentId, 'FAILED', reason);
    throw error;
  }
}

export const ingestionQueue = {
  add: async (name: string, data: IngestionJobData) => {
    try {
      return await withTimeout(getQueue().add(name, data, ingestionJobOptions));
    } catch (error: any) {
      if (!allowInlineFallback) {
        throw error;
      }

      logger.warn(`[QUEUE FALLBACK] Redis unavailable. Processing '${name}' inline.`, {
        error: error?.message,
      });
      await processIngestionData(name, data);
      return { id: `inline-${Date.now()}` };
    }
  },
};

export const initWorker = () => {
  const worker = new Worker<IngestionJobData>(
    queueName,
    async (job) => {
      await processIngestionData(job.name, job.data, job.attemptsMade, job.opts.attempts ?? 1);
    },
    { connection: getConnection() }
  );

  // Without a listener, a dropped Redis connection is an unhandled error.
  worker.on('error', (error) => {
    logger.error('Ingestion worker error', { error: error.message });
  });

  worker.on('completed', (job) => {
    logger.info(`Ingestion job completed`, { jobId: job.id, name: job.name });
  });

  worker.on('failed', (job, error) => {
    logger.error(`Ingestion job failed`, {
      jobId: job?.id,
      name: job?.name,
      error: error?.message,
    });

    if (!job) {
      return;
    }

    const attempts = job.opts.attempts ?? 1;
    if (job.attemptsMade >= attempts) {
      const deadLetterPayload: DeadLetterJobData = {
        ...job.data,
        failedReason: error?.message ?? 'Unknown ingestion failure',
        failedAt: new Date().toISOString(),
        attemptsMade: job.attemptsMade,
      };

      getDeadLetterQueue().add(job.name, deadLetterPayload).catch((deadLetterError) => {
        logger.error('Failed to persist ingestion dead-letter job', {
          jobId: job.id,
          name: job.name,
          error: deadLetterError?.message,
        });
      });
    }
  });

  logger.info('Background ingestion worker initialized');
  return worker;
};

export const getDeadLetterJobs = async () => {
  const q = getDeadLetterQueue();
  const jobs = await q.getJobs(['waiting', 'active', 'delayed', 'completed', 'failed']);
  return jobs.map(j => ({
    id: j.id,
    name: j.name,
    data: j.data,
    timestamp: j.timestamp,
    finishedOn: j.finishedOn,
    failedReason: j.failedReason,
  }));
};

/** Returns false if the job isn't in the dead-letter queue (any more). */
export const retryDeadLetterJob = async (jobId: string): Promise<boolean> => {
  const dlq = getDeadLetterQueue();
  const job = await dlq.getJob(jobId);
  
  if (!job) {
    return false;
  }

  // Shown as failed until now
  await prisma.document.updateMany({
    where: { id: job.data.documentId },
    data: { status: 'PROCESSING', errorReason: null, progress: 0, detailedStatus: 'Queued for re-processing' },
  });

  // Add back to main queue
  await ingestionQueue.add(job.name, job.data);
  
  // Remove from DLQ
  await job.remove();
  
  return true;
};

import { Queue } from "bullmq";
import { getRedisClient, isRedisReady } from "../config/redis.js";
import logger from "../utils/logger.js";

let aiQueue = null;
let notificationQueue = null;

const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 2000,
  },
  removeOnComplete: { age: 3600, count: 500 },
  removeOnFail: { age: 86400, count: 1000 },
};

export function getAIQueue() {
  if (!isRedisReady()) return null;
  if (!aiQueue) {
    aiQueue = new Queue("ai-tasks", {
      connection: getRedisClient(),
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
  }
  return aiQueue;
}

export function getNotificationQueue() {
  if (!isRedisReady()) return null;
  if (!notificationQueue) {
    notificationQueue = new Queue("notifications", {
      connection: getRedisClient(),
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
  }
  return notificationQueue;
}

/**
 * Enqueues an idempotent AI job if Redis/BullMQ is connected.
 * Returns { queued: true, jobId } or { queued: false } when running synchronously.
 */
export async function enqueueAIJob(name, data, { jobId = null } = {}) {
  const queue = getAIQueue();
  if (!queue) return { queued: false, jobId: null };

  try {
    const job = await queue.add(name, data, {
      ...(jobId ? { jobId } : {}),
    });
    logger.info(`[Queue] Enqueued '${name}' (jobId: ${job.id})`);
    return { queued: true, jobId: job.id };
  } catch (err) {
    logger.warn(`[Queue] Failed to enqueue '${name}': ${err.message}`);
    return { queued: false, jobId: null };
  }
}

/**
 * Returns job status strictly if owned by the requesting userId.
 */
export async function getJobStatusForUser(jobId, userId) {
  const queue = getAIQueue();
  if (!queue) return null;

  const job = await queue.getJob(jobId);
  if (!job) return null;
  if (String(job.data?.userId) !== String(userId)) {
    return "forbidden";
  }

  const state = await job.getState();
  return {
    id: job.id,
    name: job.name,
    state,
    progress: job.progress || 0,
    attemptsMade: job.attemptsMade || 0,
    failedReason: state === "failed" ? job.failedReason : null,
    finishedOn: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
    result: state === "completed" ? job.returnvalue : null,
  };
}

export async function closeQueues() {
  await Promise.all([
    aiQueue?.close().catch(() => {}),
    notificationQueue?.close().catch(() => {}),
  ]);
  aiQueue = null;
  notificationQueue = null;
}

export default {
  getAIQueue,
  getNotificationQueue,
  enqueueAIJob,
  getJobStatusForUser,
  closeQueues,
};

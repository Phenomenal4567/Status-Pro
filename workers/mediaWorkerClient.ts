import {
  runMediabunnyTask,
  type VideoEngineTaskRequest,
  type VideoEngineTaskResult,
} from '@/lib/media/engines/mediabunnyEngine';
import { MediaProcessingError, type MediaErrorCode } from '@/lib/media/errors';
import type { WorkerRequestMessage, WorkerResponseMessage } from './mediabunny.worker';

// Pooled reusable worker eliminates cold-start worker instantiation & Mediabunny re-parsing
// across multi-segment splits and batch processing queues.
let pooledWorker: Worker | null = null;
let workerBusy = false;
let idleCleanupTimer: ReturnType<typeof setTimeout> | null = null;
const WORKER_IDLE_TIMEOUT_MS = 30_000;

function clearIdleTimer() {
  if (idleCleanupTimer !== null) {
    clearTimeout(idleCleanupTimer);
    idleCleanupTimer = null;
  }
}

export function disposeMediaWorker(): void {
  clearIdleTimer();
  if (pooledWorker) {
    try {
      pooledWorker.terminate();
    } catch {
      // ignore
    }
    pooledWorker = null;
  }
  workerBusy = false;
}

function scheduleIdleCleanup() {
  clearIdleTimer();
  idleCleanupTimer = setTimeout(() => {
    if (!workerBusy) {
      disposeMediaWorker();
    }
  }, WORKER_IDLE_TIMEOUT_MS);
}

function acquireWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  clearIdleTimer();
  if (pooledWorker && !workerBusy) {
    return pooledWorker;
  }
  try {
    const w = new Worker(new URL('./mediabunny.worker.ts', import.meta.url), {
      type: 'module',
    });
    if (!pooledWorker) {
      pooledWorker = w;
    }
    return w;
  } catch {
    return null;
  }
}

/**
 * Executes a Mediabunny/WebCodecs task inside a pooled dedicated Web Worker to keep the UI smooth.
 * Falls back cleanly to direct execution if Worker creation or WebCodecs-in-Worker is unavailable.
 */
export async function runMediabunnyInWorker(
  request: VideoEngineTaskRequest,
): Promise<VideoEngineTaskResult> {
  const worker = acquireWorker();
  if (!worker) {
    return runMediabunnyTask(request);
  }

  const isPooled = worker === pooledWorker;
  if (isPooled) workerBusy = true;

  const jobId = crypto.randomUUID();
  const { onProgress, signal, ...serializablePayload } = request;

  return new Promise<VideoEngineTaskResult>((resolve, reject) => {
    let settled = false;

    const releaseWorker = (terminateNow: boolean) => {
      signal?.removeEventListener('abort', handleAbort);
      worker.onmessage = null;
      worker.onerror = null;

      if (terminateNow || !isPooled) {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        if (isPooled) {
          pooledWorker = null;
          workerBusy = false;
          clearIdleTimer();
        }
      } else {
        workerBusy = false;
        scheduleIdleCleanup();
      }
    };

    const handleAbort = () => {
      if (settled) return;
      try {
        const cancelMsg: WorkerRequestMessage = { type: 'cancel', jobId };
        worker.postMessage(cancelMsg);
      } catch {
        // ignore
      }
      settled = true;
      // Terminate immediately on cancel so WebCodecs sessions and memory release without delay
      releaseWorker(true);
      reject(new MediaProcessingError('CANCELLED', 'Processing was cancelled.'));
    };

    if (signal?.aborted) {
      releaseWorker(false);
      reject(new MediaProcessingError('CANCELLED', 'Processing was cancelled.'));
      return;
    }

    signal?.addEventListener('abort', handleAbort, { once: true });

    worker.onmessage = (event: MessageEvent<WorkerResponseMessage>) => {
      const msg = event.data;
      if (!msg || msg.jobId !== jobId) return;

      if (msg.type === 'progress') {
        onProgress?.(msg.progress, msg.stage);
        return;
      }

      if (msg.type === 'result') {
        if (settled) return;
        settled = true;
        releaseWorker(false);
        resolve(msg.result);
        return;
      }

      if (msg.type === 'error') {
        if (settled) return;
        settled = true;
        releaseWorker(msg.code === 'CANCELLED');
        reject(
          new MediaProcessingError(
            (msg.code as MediaErrorCode) || 'EXPORT_FAILED',
            msg.userMessage,
            msg.technicalDetail,
          ),
        );
      }
    };

    worker.onerror = () => {
      if (settled) return;
      settled = true;
      releaseWorker(true);
      // Worker failed to boot or lacks WebCodecs inside worker scope — retry directly
      runMediabunnyTask(request).then(resolve, reject);
    };

    const startMsg: WorkerRequestMessage = {
      type: 'run',
      jobId,
      payload: serializablePayload,
    };
    worker.postMessage(startMsg);
  });
}

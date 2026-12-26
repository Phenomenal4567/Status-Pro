import {
  runMediabunnyTask,
  type VideoEngineTaskRequest,
  type VideoEngineTaskResult,
} from '@/lib/media/engines/mediabunnyEngine';
import { MediaProcessingError, type MediaErrorCode } from '@/lib/media/errors';
import type { WorkerRequestMessage, WorkerResponseMessage } from './mediabunny.worker';

/**
 * Executes a Mediabunny/WebCodecs task inside a dedicated Web Worker to keep the UI smooth.
 * Falls back cleanly to direct execution if Worker creation or WebCodecs-in-Worker is unavailable.
 */
export async function runMediabunnyInWorker(
  request: VideoEngineTaskRequest,
): Promise<VideoEngineTaskResult> {
  if (typeof Worker === 'undefined') {
    return runMediabunnyTask(request);
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL('./mediabunny.worker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return runMediabunnyTask(request);
  }

  const jobId = crypto.randomUUID();
  const { onProgress, signal, ...serializablePayload } = request;

  return new Promise<VideoEngineTaskResult>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', handleAbort);
      worker.terminate();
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
      cleanup();
      reject(new MediaProcessingError('CANCELLED', 'Processing was cancelled.'));
    };

    if (signal?.aborted) {
      cleanup();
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
        cleanup();
        resolve(msg.result);
        return;
      }

      if (msg.type === 'error') {
        if (settled) return;
        settled = true;
        cleanup();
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
      cleanup();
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

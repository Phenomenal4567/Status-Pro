/// <reference lib="webworker" />

import { runMediabunnyTask, type VideoEngineTaskRequest } from '@/lib/media/engines/mediabunnyEngine';
import { normalizeMediaError } from '@/lib/media/errors';

export type WorkerRequestMessage =
  | {
      type: 'run';
      jobId: string;
      payload: Omit<VideoEngineTaskRequest, 'onProgress' | 'signal'>;
    }
  | {
      type: 'cancel';
      jobId: string;
    };

export type WorkerResponseMessage =
  | {
      type: 'progress';
      jobId: string;
      progress: number;
      stage: string;
    }
  | {
      type: 'result';
      jobId: string;
      result: {
        buffer: ArrayBuffer;
        mimeType: string;
        engineUsed: 'mediabunny-webcodecs' | 'mediabunny-remux';
        streamCopied: boolean;
        audioPreserved: boolean;
        audioStreamCopied?: boolean;
        hardwareAccelerated?: boolean;
        notes: string[];
      };
    }
  | {
      type: 'error';
      jobId: string;
      code: string;
      userMessage: string;
      technicalDetail?: string;
    };

const controllers = new Map<string, AbortController>();

self.onmessage = async (event: MessageEvent<WorkerRequestMessage>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    const ctrl = controllers.get(msg.jobId);
    if (ctrl) {
      ctrl.abort();
      controllers.delete(msg.jobId);
    }
    return;
  }

  if (msg.type === 'run') {
    const controller = new AbortController();
    controllers.set(msg.jobId, controller);

    try {
      const result = await runMediabunnyTask({
        ...msg.payload,
        signal: controller.signal,
        onProgress: (progress, stage) => {
          const progressMsg: WorkerResponseMessage = {
            type: 'progress',
            jobId: msg.jobId,
            progress,
            stage,
          };
          self.postMessage(progressMsg);
        },
      });

      const doneMsg: WorkerResponseMessage = {
        type: 'result',
        jobId: msg.jobId,
        result,
      };
      // Zero-copy transfer of the output ArrayBuffer back to main thread
      self.postMessage(doneMsg, [result.buffer]);
    } catch (err) {
      const norm = normalizeMediaError(err, 'EXPORT_FAILED');
      const errMsg: WorkerResponseMessage = {
        type: 'error',
        jobId: msg.jobId,
        code: norm.code,
        userMessage: norm.userMessage,
        technicalDetail: norm.technicalDetail,
      };
      self.postMessage(errMsg);
    } finally {
      controllers.delete(msg.jobId);
    }
  }
};

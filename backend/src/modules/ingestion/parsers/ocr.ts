import path from 'path';
import { createWorker } from 'tesseract.js';

// The language data ships as a package, so OCR doesn't depend on a CDN.
const LANG_PATH = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
const PAGE_TIMEOUT_MS = 120_000;

const toError = (reason: unknown) => (reason instanceof Error ? reason : new Error(String(reason)));

/**
 * Runs `fn` with a function that reads the text of one image.
 *
 * tesseract.js throws from an event handler when no errorHandler is set, which
 * ends the whole process: one damaged image would take the API down. Some
 * failures are also only reported there, never on the promise, so every step
 * races against it (and against a timeout).
 */
export async function withOcr<T>(fn: (readText: (image: Buffer) => Promise<string>) => Promise<T>): Promise<T> {
  let fail!: (error: Error) => void;
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  failed.catch(() => {});

  const guard = async <R>(work: Promise<R>): Promise<R> => {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Text recognition took too long')), PAGE_TIMEOUT_MS);
    });
    work.catch(() => {});
    try {
      return await Promise.race([work, failed, timeout]);
    } catch (error) {
      throw toError(error);
    } finally {
      clearTimeout(timer);
    }
  };

  const created = createWorker('eng', undefined, {
    langPath: LANG_PATH,
    cacheMethod: 'none',
    errorHandler: (reason: unknown) => fail(toError(reason)),
  });
  try {
    const worker = await guard(created);
    return await fn(async (image) => (await guard(worker.recognize(image))).data.text);
  } finally {
    created.then((worker) => worker.terminate()).catch(() => {});
  }
}

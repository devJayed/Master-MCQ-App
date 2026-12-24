const path = require('node:path');
const { Worker } = require('node:worker_threads');

const maxConcurrentParsers = 2;
const startupDeadlineMs = 30000;
const parserDeadlineMs = 5000;
const maxInputBytes = 4 * 1024 * 1024;
let activeParsers = 0;

function workbookError(message, status, errors) {
  return Object.assign(new Error(message), { status, errors });
}

async function parseWrittenQuestionWorkbook(buffer, imageMap) {
  if (!Buffer.isBuffer(buffer) || buffer.length > maxInputBytes) {
    throw workbookError('The Excel workbook must be 4 MB or smaller.', 413);
  }
  if (activeParsers >= maxConcurrentParsers) {
    throw workbookError('The workbook importer is busy. Try again shortly.', 503);
  }
  activeParsers++;
  let worker;
  try {
    // Transfer only the workbook bytes, without a Buffer slab or other request state.
    const bytes = Uint8Array.from(buffer);
    worker = new Worker(path.join(__dirname, 'writtenQuestionWorkbook.worker.js'), {
      workerData: { bytes, imageMap },
      transferList: [bytes.buffer],
      env: {
        ...(process.env.CLOUDINARY_CLOUD_NAME
          ? { CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME }
          : {}),
      },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
    });
  } catch {
    activeParsers--;
    throw workbookError('The workbook importer could not start. Try again shortly.', 503);
  }

  let deadline;
  try {
    return await new Promise((resolve, reject) => {
      deadline = setTimeout(
        () =>
          reject(
            workbookError('The workbook importer took too long to start. Try again shortly.', 503)
          ),
        startupDeadlineMs
      );
      worker.on('message', ({ ready, result, error }) => {
        if (ready) {
          clearTimeout(deadline);
          deadline = setTimeout(
            () => reject(workbookError('The workbook took too long to read.', 422)),
            parserDeadlineMs
          );
          return;
        }
        if (error) reject(workbookError(error.message, 400, error.errors));
        else resolve(result);
      });
      worker.once('error', () =>
        reject(workbookError('The workbook parser could not read this file.', 422))
      );
      worker.once('exit', () =>
        reject(workbookError('The workbook parser stopped before completing.', 422))
      );
    });
  } finally {
    clearTimeout(deadline);
    try {
      await worker.terminate();
    } finally {
      activeParsers--;
    }
  }
}

module.exports = { parseWrittenQuestionWorkbook };

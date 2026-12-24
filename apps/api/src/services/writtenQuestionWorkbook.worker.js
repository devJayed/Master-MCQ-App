const { parentPort, workerData } = require('node:worker_threads');
const { inflateRawSync } = require('node:zlib');

const maxEntryCount = 256;
const maxEntryBytes = 8 * 1024 * 1024;
const maxExpandedBytes = 16 * 1024 * 1024;
const localSignature = 0x04034b50;
const centralSignature = 0x02014b50;
const descriptorSignature = 0x08074b50;
const endSignature = Buffer.from('504b0506', 'hex');

function invalidArchive() {
  return new Error('The XLSX file is not a supported Excel archive.');
}

function checkArchive(buffer) {
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== localSignature) return;

  // Use the same final signature as the workbook reader and validate every offset before reading.
  const end = buffer.lastIndexOf(endSignature);
  if (end < 0 || end + 22 > buffer.length) throw invalidArchive();
  const count = buffer.readUInt16LE(end + 10);
  const centralSize = buffer.readUInt32LE(end + 12);
  const centralStart = buffer.readUInt32LE(end + 16);
  if (
    buffer.readUInt32LE(end + 4) !== 0 ||
    buffer.readUInt16LE(end + 8) !== count ||
    end + 22 + buffer.readUInt16LE(end + 20) !== buffer.length ||
    centralStart + centralSize !== end ||
    count < 1 ||
    count > maxEntryCount
  ) {
    throw invalidArchive();
  }

  let central = centralStart;
  let expandedBytes = 0;
  const entries = [];
  for (let index = 0; index < count; index++) {
    if (central + 46 > end || buffer.readUInt32LE(central) !== centralSignature) {
      throw invalidArchive();
    }
    const flags = buffer.readUInt16LE(central + 8);
    const method = buffer.readUInt16LE(central + 10);
    const crc = buffer.readUInt32LE(central + 16);
    const compressed = buffer.readUInt32LE(central + 20);
    const expanded = buffer.readUInt32LE(central + 24);
    const nameLength = buffer.readUInt16LE(central + 28);
    const centralEnd =
      central +
      46 +
      nameLength +
      buffer.readUInt16LE(central + 30) +
      buffer.readUInt16LE(central + 32);
    const local = buffer.readUInt32LE(central + 42);
    if (
      centralEnd > end ||
      !nameLength ||
      buffer.readUInt16LE(central + 34) !== 0 ||
      local + 30 > centralStart ||
      buffer.readUInt32LE(local) !== localSignature ||
      buffer.readUInt16LE(local + 6) !== flags ||
      buffer.readUInt16LE(local + 8) !== method ||
      buffer.readUInt16LE(local + 26) !== nameLength ||
      flags & 0x2041 ||
      (method !== 0 && method !== 8)
    ) {
      throw invalidArchive();
    }
    expandedBytes += expanded;
    if (expanded > maxEntryBytes || expandedBytes > maxExpandedBytes) {
      throw new Error('The expanded XLSX file exceeds the worksheet archive size limit.');
    }
    const dataStart = local + 30 + nameLength + buffer.readUInt16LE(local + 28);
    const dataEnd = dataStart + compressed;
    if (
      dataEnd > centralStart ||
      !buffer
        .subarray(local + 30, local + 30 + nameLength)
        .equals(buffer.subarray(central + 46, central + 46 + nameLength))
    ) {
      throw invalidArchive();
    }

    let entryEnd = dataEnd;
    if (flags & 8) {
      if (dataEnd + 12 > centralStart) throw invalidArchive();
      const descriptor = dataEnd + (buffer.readUInt32LE(dataEnd) === descriptorSignature ? 4 : 0);
      entryEnd = descriptor + 12;
      if (
        entryEnd > centralStart ||
        buffer.readUInt32LE(descriptor) !== crc ||
        buffer.readUInt32LE(descriptor + 4) !== compressed ||
        buffer.readUInt32LE(descriptor + 8) !== expanded ||
        ![0, compressed].includes(buffer.readUInt32LE(local + 18)) ||
        ![0, expanded].includes(buffer.readUInt32LE(local + 22)) ||
        // The legacy reader uses the local compressed size for stored records.
        (method === 0 && buffer.readUInt32LE(local + 18) !== compressed)
      ) {
        throw invalidArchive();
      }
    } else if (
      buffer.readUInt32LE(local + 14) !== crc ||
      buffer.readUInt32LE(local + 18) !== compressed ||
      buffer.readUInt32LE(local + 22) !== expanded
    ) {
      throw invalidArchive();
    }
    entries.push({ local, entryEnd, dataStart, dataEnd, method, expanded });
    central = centralEnd;
  }
  if (central !== end) throw invalidArchive();

  entries.sort((first, second) => first.local - second.local);
  let lastEnd = 0;
  for (const { local, entryEnd, dataStart, dataEnd, method, expanded } of entries) {
    if (local < lastEnd) throw invalidArchive();
    lastEnd = entryEnd;
    const encoded = buffer.subarray(dataStart, dataEnd);
    if (method === 0) {
      if (encoded.length !== expanded) throw invalidArchive();
    } else {
      // A forged size must not let the parser inflate more than the declared output.
      let result;
      try {
        result = inflateRawSync(encoded, { maxOutputLength: Math.max(1, expanded), info: true });
      } catch {
        throw invalidArchive();
      }
      if (result.buffer.length !== expanded || result.engine.bytesWritten !== encoded.length) {
        throw invalidArchive();
      }
    }
  }
}

try {
  const { readWrittenQuestionWorkbook } = require('./writtenQuestionWorkbook.service');
  // Keep archive validation and parsing together under the input processing deadline.
  parentPort.postMessage({ ready: true });
  const buffer = Buffer.from(workerData.bytes);
  checkArchive(buffer);
  parentPort.postMessage({ result: readWrittenQuestionWorkbook(buffer, workerData.imageMap) });
} catch (error) {
  parentPort.postMessage({
    error: {
      message: String(error.message).slice(0, 1000),
      errors: Array.isArray(error.errors)
        ? error.errors.slice(0, 99).map(({ row, message }) => ({
            row,
            message: String(message).slice(0, 1000),
          }))
        : undefined,
    },
  });
}

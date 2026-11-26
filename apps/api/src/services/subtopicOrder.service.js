const mongoose = require('mongoose');
const Subtopic = require('../models/Subtopic');

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function reorderSubtopics(items) {
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.some(
      (item) =>
        !item ||
        !mongoose.isObjectIdOrHexString(item.id) ||
        !Number.isSafeInteger(item.order) ||
        item.order < 1 ||
        item.order > items.length
    ) ||
    new Set(items.map((item) => String(item.id).toLowerCase())).size !== items.length ||
    new Set(items.map((item) => item.order)).size !== items.length
  )
    throw fail(400, 'Provide unique subtopic IDs and consecutive order positions starting at one.');

  const requested = [...items].sort((a, b) => a.order - b.order);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const selected = await Subtopic.find({ _id: { $in: items.map((item) => item.id) } }).lean();
    if (
      selected.length !== items.length ||
      new Set(selected.map((row) => String(row.topicId))).size !== 1 ||
      selected.some((row) => !row.isActive)
    ) {
      throw fail(400, 'Subtopics must be active and belong to the same topic.');
    }
    // Archived rows still occupy positions in the unique index.
    const siblings = await Subtopic.find({ topicId: selected[0].topicId }).lean();
    if (siblings.filter((row) => row.isActive).length !== items.length) {
      throw fail(409, 'The subtopic list has changed. Refresh and try again.');
    }
    const highestOrder = Math.max(0, ...siblings.map((row) => row.order));
    if (!Number.isSafeInteger(highestOrder + items.length)) {
      throw fail(409, 'Subtopic order values need repair before reordering.');
    }
    try {
      // Order is a sort key, not a displayed position. Allocate fresh positive
      // keys above all siblings instead of swapping occupied unique keys or
      // persisting temporary negative values. This also repairs old negatives
      // on active records and works on standalone MongoDB.
      await Subtopic.bulkWrite(
        requested.map((item, index) => ({
          updateOne: {
            filter: { _id: item.id, topicId: selected[0].topicId, isActive: true },
            update: { $set: { order: highestOrder + index + 1 } },
          },
        })),
        { ordered: true }
      );
      return await Subtopic.find({ topicId: selected[0].topicId, isActive: true })
        .sort('order')
        .lean();
    } catch (error) {
      // A concurrent reorder/addition can claim the fresh range. Reread all
      // occupied keys (including any partial write) before retrying.
      if (error.code !== 11000) throw error;
      if (attempt === 4) {
        throw fail(409, 'Subtopic order changed while saving. Refresh and try again.');
      }
    }
  }
}

module.exports = { reorderSubtopics };

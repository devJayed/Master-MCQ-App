const mongoose = require('mongoose');

const practiceBookmarkSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
  },
  { timestamps: true }
);

practiceBookmarkSchema.index({ studentId: 1, questionId: 1 }, { unique: true });

module.exports = mongoose.model('PracticeBookmark', practiceBookmarkSchema);

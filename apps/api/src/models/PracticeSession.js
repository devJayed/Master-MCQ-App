const mongoose = require('mongoose');

const resultSchema = new mongoose.Schema(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    selectedAnswer: { type: String, enum: ['A', 'B', 'C', 'D'], default: null },
    correctAnswer: { type: String, enum: ['A', 'B', 'C', 'D'], default: null },
    status: { type: String, enum: ['correct', 'incorrect', 'skipped'], required: true },
    questionUpdatedAt: Date,
  },
  { _id: false }
);

const practiceSessionSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    subtopicId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subtopic', required: true },
    questionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Question' }],
    position: { type: Number, default: 0, min: 0 },
    active: { type: Boolean, default: true },
    results: [resultSchema],
  },
  { timestamps: true }
);

practiceSessionSchema.index(
  { studentId: 1, subtopicId: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
practiceSessionSchema.index({ studentId: 1, subtopicId: 1, updatedAt: -1 });

module.exports = mongoose.model('PracticeSession', practiceSessionSchema);

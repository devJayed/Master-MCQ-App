const { Schema, model } = require('mongoose');
const { directQuestionStatuses } = require('../services/directQuestionImport.service');

const blocks = { type: [Schema.Types.Mixed], required: true };

const stimulusSchema = new Schema(
  {
    id: { type: String, required: true },
    content: blocks,
  },
  { _id: false, id: false }
);

const questionSchema = new Schema(
  {
    number: { type: Number, required: true },
    question: blocks,
    options: { type: [[Schema.Types.Mixed]], required: true },
    correctOption: { type: Number, required: true, min: 0, max: 3 },
    explanation: blocks,
    stimulusId: String,
    tags: [String],
    status: { type: String, enum: directQuestionStatuses, default: 'published' },
  },
  { _id: false }
);

const paperSchema = new Schema(
  {
    year: { type: Number, required: true },
    board: { type: String, required: true },
    stimuli: [stimulusSchema],
    questions: { type: [questionSchema], required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'direct_questions', timestamps: true, autoIndex: true }
);

paperSchema.index({ year: -1, board: 1 }, { unique: true });
paperSchema.index({ 'questions.tags': 1 });

module.exports = model('DirectQuestionPaper', paperSchema);

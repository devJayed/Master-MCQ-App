const { Schema, model } = require('mongoose');

const pageSchema = new Schema(
  {
    url: { type: String, required: true },
    width: { type: Number, required: true, min: 1 },
    height: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const MAX_PAGES = 8;
const MAX_TRANSCRIPT_BYTES = 64 * 1024;
const paperSchema = new Schema(
  {
    year: { type: Number, required: true, min: 1000, max: 9999 },
    board: { type: String, required: true },
    pages: {
      type: [pageSchema],
      required: true,
      validate(pages) {
        return (
          pages.length <= MAX_PAGES &&
          (pages.length > 0 || (this.format === 'html' && Boolean(this.transcript?.trim())))
        );
      },
    },
    transcript: {
      type: String,
      validate: (value) =>
        Boolean(value.trim()) && Buffer.byteLength(value, 'utf8') <= MAX_TRANSCRIPT_BYTES,
    },
    format: { type: String, enum: ['html'] },
    sourceHidden: { type: Boolean },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { collection: 'written_question_papers', timestamps: true, autoIndex: true }
);

paperSchema.index({ year: -1, board: 1 }, { unique: true });

module.exports = model('WrittenQuestionPaper', paperSchema);
module.exports.MAX_PAGES = MAX_PAGES;
module.exports.MAX_TRANSCRIPT_BYTES = MAX_TRANSCRIPT_BYTES;

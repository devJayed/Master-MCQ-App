'use client';

import { RichContent, Stimulus } from './RichContent';

const boardLabels = {
  all: 'সকল বোর্ড',
  dhaka: 'ঢাকা',
  chattogram: 'চট্টগ্রাম',
  cumilla: 'কুমিল্লা',
  rajshahi: 'রাজশাহী',
  jashore: 'যশোর',
  barishal: 'বরিশাল',
  sylhet: 'সিলেট',
  dinajpur: 'দিনাজপুর',
  mymensingh: 'ময়মনসিংহ',
  madrasah: 'মাদ্রাসা',
};
const optionLabels = ['ক', 'খ', 'গ', 'ঘ'];
const statusLabels = { published: 'প্রকাশিত', draft: 'খসড়া', archived: 'আর্কাইভ করা' };

export const directBoardLabel = (board) => boardLabels[board] ?? board;
export const directBoardTitle = (board) =>
  board === 'all' ? directBoardLabel(board) : `${directBoardLabel(board)} বোর্ড`;

const banglaBlocks = (value) => ({
  bn: Array.isArray(value) ? value : [{ type: 'text', text: value }],
});

function DirectContent({ value }) {
  return <RichContent content={banglaBlocks(value)} language="bn" />;
}

function DirectQuestion({ question, showAnswers, showMetadata }) {
  return (
    <article className="min-w-0 rounded-box border border-base-300 bg-base-100 p-4 shadow-sm sm:p-6">
      {showMetadata && (
        <dl className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-base-content/70">
          <div className="flex gap-1">
            <dt className="font-semibold">ট্যাগ</dt>
            <dd>{question.tags?.join(', ') || '—'}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="font-semibold">অবস্থা</dt>
            <dd>{statusLabels[question.status ?? 'published'] ?? question.status}</dd>
          </div>
        </dl>
      )}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 font-semibold">
        <span aria-label={`প্রশ্ন ${question.number.toLocaleString('bn-BD')}`}>
          {question.number.toLocaleString('bn-BD')}।
        </span>
        <DirectContent value={question.question} />
      </div>
      <ul className="mt-3 grid gap-2">
        {question.options.map((option, index) => (
          <li
            key={optionLabels[index]}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-lg bg-base-200/50 px-3 py-2"
          >
            <span className="my-1 font-medium">({optionLabels[index]})</span>
            <DirectContent value={option} />
          </li>
        ))}
      </ul>
      <details open={showAnswers || undefined} className="mt-4 rounded-lg border border-base-300">
        <summary className="cursor-pointer rounded-lg px-3 py-2 font-semibold text-primary focus-visible:outline focus-visible:outline-2">
          উত্তর ও ব্যাখ্যা
        </summary>
        <div className="border-t border-base-300 px-3 py-2">
          <p className="font-semibold">সঠিক উত্তর ({optionLabels[question.correctOption]})</p>
          <DirectContent value={question.explanation} />
        </div>
      </details>
    </article>
  );
}

export function DirectQuestionPaper({
  paper,
  showAnswers = false,
  showMetadata = false,
  headingPrefix,
}) {
  const stimuli = new Map(paper.stimuli.map(({ id, content }) => [id, content]));
  const groups = [];
  for (const question of paper.questions) {
    const stimulusId = question.stimulusId ?? null;
    const previous = groups.at(-1);
    if (previous?.stimulusId === stimulusId) {
      previous.questions.push(question);
    } else {
      groups.push({ stimulusId, questions: [question] });
    }
  }

  return (
    <section className="space-y-4" lang="bn" aria-label="বোর্ড প্রশ্নপত্র">
      <h2 className="font-display text-2xl font-bold">
        {headingPrefix && `${headingPrefix} · `}
        {directBoardTitle(paper.board)} ·{' '}
        {paper.year.toLocaleString('bn-BD', { useGrouping: false })}
      </h2>
      {groups.map(({ stimulusId, questions }) => (
        <div key={questions[0].number} className="space-y-3">
          {stimuli.has(stimulusId) && (
            <Stimulus
              stimulus={{
                title: { bn: 'উদ্দীপক' },
                content: banglaBlocks(stimuli.get(stimulusId)),
              }}
              language="bn"
            />
          )}
          {questions.map((question) => (
            <DirectQuestion
              key={question.number}
              question={question}
              showAnswers={showAnswers}
              showMetadata={showMetadata}
            />
          ))}
        </div>
      ))}
    </section>
  );
}

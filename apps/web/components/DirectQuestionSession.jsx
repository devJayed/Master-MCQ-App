'use client';

import { ArrowLeft, ArrowRight, Clock } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { directBoardLabel } from './DirectQuestionPaper';
import { useLanguage } from './LanguageProvider';
import { RichContent, Stimulus } from './RichContent';

const secondsPerQuestion = 60;
const optionLabels = ['ক', 'খ', 'গ', 'ঘ'];
const copy = {
  en: {
    practice: 'Practice Mode',
    exam: 'Exam Mode',
    back: 'Back to board questions',
    cancel: 'Leave this attempt? Your answers will be lost.',
    question: 'Question',
    source: 'Source',
    progress: 'Questions answered',
    time: 'Time remaining',
    skip: 'Skip question',
    next: 'Next question',
    previous: 'Previous',
    finish: 'Finish',
    submit: 'Submit exam',
    confirm: (count) => `You have ${count} unanswered questions. Submit the exam?`,
    complete: 'Attempt complete',
    score: 'Score',
    accuracy: 'Accuracy',
    timeout: 'Time is up. Your exam has been scored.',
    correct: 'Correct',
    incorrect: 'Incorrect',
    skipped: 'Unanswered',
    chosen: 'Your answer',
    answer: 'Correct answer',
    review: 'Review answers',
    explanation: 'Explanation',
  },
  bn: {
    practice: 'অনুশীলন মোড',
    exam: 'পরীক্ষা মোড',
    back: 'বোর্ড প্রশ্নে ফিরুন',
    cancel: 'এই সেশন ছেড়ে যাবেন? আপনার উত্তরগুলো মুছে যাবে।',
    question: 'প্রশ্ন',
    source: 'উৎস',
    progress: 'উত্তর দেওয়া হয়েছে',
    time: 'বাকি সময়',
    skip: 'প্রশ্ন এড়িয়ে যান',
    next: 'পরের প্রশ্ন',
    previous: 'আগের প্রশ্ন',
    finish: 'শেষ করুন',
    submit: 'পরীক্ষা জমা দিন',
    confirm: (count) => `${count}টি প্রশ্নের উত্তর বাকি আছে। পরীক্ষা জমা দেবেন?`,
    complete: 'সেশন সম্পন্ন হয়েছে',
    score: 'প্রাপ্ত নম্বর',
    accuracy: 'উত্তরের নির্ভুলতা',
    timeout: 'সময় শেষ। আপনার পরীক্ষার ফলাফল নিচে দেওয়া হলো।',
    correct: 'সঠিক',
    incorrect: 'ভুল',
    skipped: 'উত্তর দেওয়া হয়নি',
    chosen: 'আপনার উত্তর',
    answer: 'সঠিক উত্তর',
    review: 'উত্তর পর্যালোচনা',
    explanation: 'ব্যাখ্যা',
  },
};

const banglaBlocks = (value) => ({
  bn: Array.isArray(value) ? value : value ? [{ type: 'text', text: value }] : [],
});

function QuestionContent({ entry, answer, revealed, onSelect, labels, format }) {
  const { question, stimulus, paper } = entry;
  const group = useId();
  const result = useRef(null);
  const focusFeedback = revealed && Boolean(onSelect);
  const outcome =
    answer == null ? 'skipped' : answer === question.correctOption ? 'correct' : 'incorrect';

  useEffect(() => {
    if (focusFeedback) result.current?.focus();
  }, [focusFeedback]);

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-sm text-base-content/65">
        {labels.source} · <span lang="bn">{directBoardLabel(paper.board)}</span> ·{' '}
        {format(paper.year)} · {labels.question} {format(question.number)}
      </p>
      {stimulus && (
        <div lang="bn">
          <Stimulus
            stimulus={{ title: { bn: 'উদ্দীপক' }, content: banglaBlocks(stimulus) }}
            language="bn"
          />
        </div>
      )}
      <div id={`${group}-question`} lang="bn" className="break-words text-lg font-semibold">
        <RichContent content={banglaBlocks(question.question)} language="bn" />
      </div>
      <div
        role={!revealed ? 'group' : undefined}
        aria-labelledby={!revealed ? `${group}-question` : undefined}
        className="grid gap-3 sm:grid-cols-2"
      >
        {question.options.map((option, index) => {
          const selected = answer === index;
          const correct = revealed && question.correctOption === index;
          const tone = correct
            ? 'border-success bg-success/10'
            : selected && revealed
              ? 'border-error bg-error/10'
              : selected
                ? 'border-primary bg-primary/10'
                : 'border-base-300 hover:border-primary/60';
          const optionId = `${group}-${index}`;
          return (
            <div key={optionId} className={`relative min-w-0 rounded-box border p-3 ${tone}`}>
              <div id={optionId} lang="bn" className="flex min-w-0 items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-base-200 font-semibold">
                  {optionLabels[index]}
                </span>
                <RichContent
                  className="min-w-0 flex-1 break-words [&_.overflow-x-auto]:relative [&_.overflow-x-auto]:z-20"
                  content={banglaBlocks(option)}
                  language="bn"
                />
              </div>
              {!revealed && (
                <button
                  type="button"
                  aria-labelledby={optionId}
                  aria-pressed={selected}
                  className="absolute inset-0 z-10 cursor-pointer rounded-box focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  onClick={() => onSelect(index)}
                />
              )}
              {revealed && (correct || selected) && (
                <p className="mt-2 text-sm font-semibold">
                  {[correct && labels.answer, selected && labels.chosen]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {revealed && (
        <div className="rounded-box border border-base-300 bg-base-200/50 p-4">
          <p ref={result} tabIndex={onSelect ? -1 : undefined} className="font-semibold">
            {labels[outcome]}
          </p>
          {!!banglaBlocks(question.explanation).bn.length && (
            <div className="mt-2">
              <p className="text-sm font-semibold">{labels.explanation}</p>
              <div lang="bn" className="break-words">
                <RichContent content={banglaBlocks(question.explanation)} language="bn" />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function DirectQuestionSession({ papers, mode, title, onExit }) {
  const { language } = useLanguage();
  const labels = copy[language] ?? copy.bn;
  const locale = language === 'bn' ? 'bn-BD' : 'en-US';
  const format = (value, minimumIntegerDigits = 1) =>
    value.toLocaleString(locale, { useGrouping: false, minimumIntegerDigits });
  const [entries] = useState(() =>
    papers.flatMap((paper) => {
      const stimuli = new Map(paper.stimuli.map(({ id, content }) => [id, content]));
      return paper.questions.map((question) => ({
        paper,
        question,
        stimulus: stimuli.get(question.stimulusId),
      }));
    })
  );
  const total = entries.length;
  const isExam = mode === 'exam';
  const [position, setPosition] = useState(0);
  const [answers, setAnswers] = useState({});
  const [completion, setCompletion] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(total * secondsPerQuestion);
  const [deadline] = useState(() => Date.now() + total * secondsPerQuestion * 1000);
  const heading = useRef(null);
  const modeHeadingId = useId();
  const selected = answers[position];
  const hasFeedback = !isExam && selected !== undefined;
  const answered = Object.values(answers).filter((answer) => answer != null).length;
  const correct = entries.filter(
    ({ question }, index) => answers[index] === question.correctOption
  ).length;

  useEffect(() => {
    if (!isExam || completion) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (!remaining) setCompletion('timeout');
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [isExam, deadline, completion]);

  useEffect(() => {
    heading.current?.focus();
  }, [position, completion]);

  const acceptExamAction = () => {
    if (!isExam || Date.now() < deadline) return true;
    setCompletion('timeout');
    return false;
  };

  const choose = (option) => {
    if (!acceptExamAction()) return;
    setAnswers((current) => {
      if (!isExam && current[position] !== undefined) return current;
      return { ...current, [position]: option };
    });
  };

  const finish = () => {
    if (!acceptExamAction()) return;
    if (isExam && answered < total && !window.confirm(labels.confirm(format(total - answered)))) {
      return;
    }
    if (acceptExamAction()) setCompletion('submitted');
  };

  return (
    <section className="mx-auto mt-7 max-w-4xl" lang={language} aria-labelledby={modeHeadingId}>
      <button
        type="button"
        className="btn btn-ghost btn-sm -ml-2"
        onClick={() => {
          if (completion || window.confirm(labels.cancel)) onExit();
        }}
      >
        <ArrowLeft size={16} aria-hidden="true" /> {labels.back}
      </button>
      <header className="mb-5 mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id={modeHeadingId} className="font-display text-3xl font-bold">
            {labels[mode]}
          </h2>
          <p lang="bn" className="mt-1 text-sm text-base-content/70">
            {title}
          </p>
        </div>
        {isExam && !completion && (
          <div
            role="timer"
            className="flex items-center gap-2 rounded-box bg-base-200 px-3 py-2 text-sm font-semibold"
          >
            <Clock size={16} aria-hidden="true" /> {labels.time}
            <span className="tabular-nums">
              {format(Math.floor(secondsLeft / 60), 2)}:{format(secondsLeft % 60, 2)}
            </span>
          </div>
        )}
      </header>

      {completion ? (
        <section className="space-y-5 rounded-box border border-base-300 bg-base-100 p-4 shadow-sm sm:p-7">
          <div>
            <h3 ref={heading} tabIndex={-1} className="text-2xl font-bold">
              {labels.complete}
            </h3>
            {completion === 'timeout' && <p className="mt-2 text-sm">{labels.timeout}</p>}
            <p className="mt-2 font-semibold">
              {isExam
                ? `${labels.score} · ${format(correct)} / ${format(total)}`
                : `${labels.accuracy} · ${format(answered ? Math.round((correct / answered) * 100) : 0)}%`}
            </p>
          </div>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              ['correct', correct],
              ['incorrect', answered - correct],
              ['skipped', total - answered],
            ].map(([key, value]) => (
              <div key={key} className="rounded-box border border-base-300 bg-base-200/50 p-3">
                <dt className="text-sm font-medium">{labels[key]}</dt>
                <dd className="text-2xl font-bold tabular-nums">{format(value)}</dd>
              </div>
            ))}
          </dl>
          <h4 className="font-semibold">{labels.review}</h4>
          <div className="space-y-2">
            {entries.map((entry, index) => {
              const answer = answers[index];
              const outcome =
                answer == null
                  ? 'skipped'
                  : answer === entry.question.correctOption
                    ? 'correct'
                    : 'incorrect';
              return (
                <details key={index} className="rounded-box border border-base-300">
                  <summary className="cursor-pointer rounded-box px-3 py-2 font-medium">
                    {labels.question} {format(index + 1)} · {labels[outcome]}
                  </summary>
                  <div className="border-t border-base-300 p-3">
                    <QuestionContent
                      entry={entry}
                      answer={answer}
                      revealed
                      labels={labels}
                      format={format}
                    />
                  </div>
                </details>
              );
            })}
          </div>
        </section>
      ) : (
        <>
          <div className="mb-4">
            <p className="text-sm text-base-content/70">
              {labels.progress} · {format(answered)} / {format(total)}
            </p>
            <progress
              className="progress progress-primary h-2 w-full"
              aria-label={labels.progress}
              max={total}
              value={answered}
            />
          </div>
          <section className="space-y-4 rounded-box border border-base-300 bg-base-100 p-4 shadow-sm sm:p-7">
            <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold">
              {labels.question} {format(position + 1)} / {format(total)}
            </h3>
            <QuestionContent
              key={position}
              entry={entries[position]}
              answer={selected}
              revealed={hasFeedback}
              onSelect={choose}
              labels={labels}
              format={format}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isExam && (
                <button
                  type="button"
                  className="btn btn-outline mr-auto"
                  disabled={position === 0}
                  onClick={() => setPosition(position - 1)}
                >
                  <ArrowLeft size={16} aria-hidden="true" /> {labels.previous}
                </button>
              )}
              {!isExam && !hasFeedback ? (
                <button type="button" className="btn btn-ghost" onClick={() => choose(null)}>
                  {labels.skip}
                </button>
              ) : (
                position + 1 < total && (
                  <button
                    type="button"
                    className={`btn ${isExam ? 'btn-outline' : 'btn-primary'}`}
                    onClick={() => setPosition(position + 1)}
                  >
                    {labels.next} <ArrowRight size={16} aria-hidden="true" />
                  </button>
                )
              )}
              {(isExam || (hasFeedback && position + 1 === total)) && (
                <button type="button" className="btn btn-primary" onClick={finish}>
                  {isExam ? labels.submit : labels.finish}
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </section>
  );
}

'use client';

import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Bookmark, Check, RotateCcw, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../LanguageProvider';
import { RichContent, Stimulus } from '../RichContent';
import PracticeBookmarks from './PracticeBookmarks';
import { practiceCopy } from './practiceCopy';

const sessions = '/practice/sessions';
const keys = ['A', 'B', 'C', 'D'];

function PracticeContent({ content, fallback, language }) {
  // A translation can use plain text even when the other language uses rich blocks.
  return (
    <RichContent
      content={fallback?.[language] ? undefined : content}
      fallback={fallback}
      language={language}
    />
  );
}

function OptionContent({ question, optionKey, language }) {
  return (
    <PracticeContent
      content={question.optionContent?.find((item) => item.key === optionKey)?.content}
      fallback={question.options?.find((item) => item.key === optionKey)?.text}
      language={language}
    />
  );
}

function PracticeQuestion({ session, copy, language, format, locked, answer, next, bookmark }) {
  const { question, feedback, bookmarked, position, total } = session;
  const heading = useRef(null);
  const result = useRef(null);
  const group = useId();
  const explanationId = useId();
  const [showExplanation, setShowExplanation] = useState(false);
  const isPresent = useIsPresent();
  const disabled = locked || !isPresent;
  useEffect(() => {
    (feedback ? result : heading).current?.focus();
  }, [feedback]);

  return (
    <section className="rounded-box border border-base-300 bg-base-100 p-4 shadow-sm sm:p-7">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">
          {copy.question(format(position + 1), format(total))}
        </h2>
        <button
          type="button"
          className={`btn btn-sm ${bookmarked ? 'btn-soft btn-primary' : 'btn-ghost'}`}
          disabled={disabled}
          onClick={() => bookmark(question._id, !bookmarked)}
        >
          <Bookmark size={17} fill={bookmarked ? 'currentColor' : 'none'} aria-hidden="true" />
          {bookmarked ? copy.unbookmark : copy.bookmark}
        </button>
      </div>
      <Stimulus stimulus={question.stimulus} language={language} />
      <div className="mb-5 break-words text-lg leading-relaxed">
        <PracticeContent
          content={question.questionContent}
          fallback={question.question}
          language={language}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {keys.map((key) => {
          const correct = feedback?.correctAnswer === key;
          const selected = feedback?.selectedAnswer === key;
          const tone = correct
            ? 'border-success bg-success/10'
            : selected
              ? 'border-error bg-error/10'
              : 'border-base-300 bg-base-100';
          const label = `${group}-${key}`;
          return (
            <div
              key={key}
              className={`relative flex items-start gap-3 rounded-box border p-3 transition-colors ${tone} ${feedback || disabled ? '' : 'hover:border-primary hover:bg-primary/5'}`}
            >
              <span
                id={`${label}-key`}
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-base-200 font-semibold"
              >
                {key}
              </span>
              <div
                id={label}
                className="min-w-0 flex-1 break-words pt-1 leading-relaxed [&_.overflow-x-auto]:relative [&_.overflow-x-auto]:z-20"
              >
                <OptionContent question={question} optionKey={key} language={language} />
              </div>
              {(correct || selected) && (
                <span className="flex shrink-0 items-center gap-1 pt-1 text-xs font-semibold">
                  {correct ? (
                    <Check className="text-success" size={17} aria-hidden="true" />
                  ) : (
                    <X className="text-error" size={17} aria-hidden="true" />
                  )}
                  <span className="sr-only sm:not-sr-only">
                    {correct ? copy.correct : copy.chosen}
                  </span>
                </span>
              )}
              {!feedback && (
                <button
                  type="button"
                  aria-labelledby={`${label}-key ${label}`}
                  className="absolute inset-0 z-10 rounded-box focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary enabled:cursor-pointer"
                  disabled={disabled}
                  onClick={() => answer(key)}
                />
              )}
            </div>
          );
        })}
      </div>

      {feedback && (
        <section className="mt-5 rounded-box border border-base-300 bg-base-200/50 p-4 sm:p-5">
          <h3 ref={result} tabIndex={-1} className="font-semibold">
            {copy[feedback.status]}
          </h3>
          <div className="mt-2 flex items-start gap-2">
            <span className="font-semibold">
              {copy.answer}
              {feedback.correctAnswer && ` · ${feedback.correctAnswer}`}
            </span>
            {feedback.correctAnswer && (
              <div className="min-w-0 break-words">
                <OptionContent
                  question={question}
                  optionKey={feedback.correctAnswer}
                  language={language}
                />
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm mt-4"
            aria-expanded={showExplanation}
            aria-controls={explanationId}
            onClick={() => setShowExplanation((shown) => !shown)}
          >
            {showExplanation ? copy.hideExplanation : copy.showExplanation}
          </button>
          <div id={explanationId} hidden={!showExplanation}>
            {showExplanation && (
              <div className="mt-3 break-words leading-relaxed">
                {feedback.explanation?.bn ||
                feedback.explanation?.en ||
                feedback.explanationContent?.bn?.length ||
                feedback.explanationContent?.en?.length ? (
                  <PracticeContent
                    content={feedback.explanationContent}
                    fallback={feedback.explanation}
                    language={language}
                  />
                ) : (
                  <p>{copy.noExplanation}</p>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="mt-5 flex justify-end">
        {feedback ? (
          <button
            type="button"
            className="btn btn-primary w-full sm:w-auto"
            disabled={disabled}
            onClick={next}
          >
            {position + 1 === total ? copy.finish : copy.next}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={disabled}
            onClick={() => answer(null)}
          >
            {copy.skip}
          </button>
        )}
      </div>
    </section>
  );
}

function PracticeSummary({ summary, copy, format, locked, retryWrong, restart }) {
  const heading = useRef(null);
  const isPresent = useIsPresent();
  const disabled = locked || !isPresent;
  useEffect(() => heading.current?.focus(), []);

  return (
    <section className="rounded-box border border-base-300 bg-base-100 p-5 shadow-sm sm:p-7">
      <h2 ref={heading} tabIndex={-1} className="text-2xl font-bold">
        {copy.complete}
      </h2>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {['correct', 'incorrect', 'skipped', 'accuracy'].map((metric) => (
          <div key={metric} className="rounded-box border border-base-300 bg-base-200/50 p-3">
            <dt className="text-sm font-medium">{copy[metric]}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums">
              {format(summary[metric])}
              {metric === 'accuracy' ? '%' : ''}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-base-content/75">{copy.accuracyNote}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {!!summary.incorrect && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={disabled}
            onClick={retryWrong}
          >
            <RotateCcw size={17} aria-hidden="true" /> {copy.retryWrong}
          </button>
        )}
        <button type="button" className="btn btn-outline" disabled={disabled} onClick={restart}>
          {copy.restart}
        </button>
      </div>
    </section>
  );
}

export default function PracticeSession({ subtopicId }) {
  const { language } = useLanguage();
  const copy = practiceCopy[language];
  const reducedMotion = useReducedMotion();
  const [session, setSession] = useState(null);
  const [pending, setPending] = useState(true);
  const [failure, setFailure] = useState(null);
  const [questionRevised, setQuestionRevised] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [bookmarkVersion, setBookmarkVersion] = useState(0);
  const inFlight = useRef(false);
  const format = (value) => Number(value).toLocaleString(language === 'bn' ? 'bn-BD' : 'en-US');
  const start = (body, signal) =>
    api(sessions, { method: 'POST', body: JSON.stringify({ subtopicId, ...body }), signal });

  useEffect(() => {
    const controller = new AbortController();
    start({}, controller.signal)
      .then(({ data }) => {
        if (!controller.signal.aborted) setSession(data);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setFailure({ error, retry: () => run(() => start({})) });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [subtopicId]);

  async function run(request, onSuccess = setSession, isBookmark = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    try {
      const { data } = await request();
      onSuccess(data);
    } catch (error) {
      setFailure({ error, isBookmark, retry: () => run(request, onSuccess, isBookmark) });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const bookmark = (questionId, bookmarked) =>
    run(
      () =>
        api(`/practice/bookmarks/${questionId}`, {
          method: 'PUT',
          body: JSON.stringify({ bookmarked }),
        }),
      (data) => {
        setSession((current) =>
          current?.question?._id === questionId
            ? { ...current, bookmarked: data.bookmarked }
            : current
        );
        setBookmarkVersion((version) => version + 1);
      },
      true
    );
  const progress = (action, fields = {}) => {
    const { _id: questionId, version } = session.question;
    run(
      () =>
        api(`${sessions}/${session.id}/${action}`, {
          method: 'POST',
          body: JSON.stringify({ questionId, ...fields }),
        }),
      (data) => {
        setQuestionRevised(
          action === 'answer' &&
            data.question?._id === questionId &&
            data.question.version !== version &&
            !data.feedback
        );
        setSession(data);
      }
    );
  };
  const disabled = pending || Boolean(failure && !failure.isBookmark);

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <Link href="/student/syllabus" className="btn btn-ghost btn-sm -ml-2">
        <ArrowLeft size={16} aria-hidden="true" /> {copy.syllabus}
      </Link>
      <header className="mb-5 mt-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">{copy.title}</h1>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          aria-expanded={showBookmarks}
          aria-controls="practice-bookmarks"
          onClick={() => setShowBookmarks((shown) => !shown)}
        >
          <Bookmark size={16} aria-hidden="true" /> {copy.saved}
        </button>
      </header>
      <div id="practice-bookmarks">
        {showBookmarks && (
          <PracticeBookmarks
            subtopicId={subtopicId}
            version={bookmarkVersion}
            language={language}
            copy={copy}
            disabled={disabled}
            remove={(id) => bookmark(id, false)}
          />
        )}
      </div>
      {failure && (
        <div className="alert alert-error mb-4 flex flex-wrap justify-between" role="alert">
          <span>{language === 'en' ? failure.error.message || copy.error : copy.error}</span>
          <button type="button" className="btn btn-sm" onClick={failure.retry}>
            {copy.retry}
          </button>
        </div>
      )}
      {pending && (
        <p role="status" className="mb-3 text-sm">
          {session ? copy.updating : copy.loading}
        </p>
      )}
      {questionRevised && (
        <p className="alert mb-4" role="status">
          {copy.questionRevised}
        </p>
      )}
      {!!session?.total && (
        <progress
          className="progress progress-primary mb-4 h-2 w-full"
          aria-label={copy.progress}
          max={session.total}
          value={
            session.summary ? session.total : session.position + Number(Boolean(session.feedback))
          }
        />
      )}
      <AnimatePresence initial={false} mode="wait">
        {session && (
          <motion.div
            key={session.question ? `${session.id}-${session.position}` : session.id || 'empty'}
            initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
          >
            {session.summary ? (
              <PracticeSummary
                summary={session.summary}
                copy={copy}
                format={format}
                locked={disabled}
                retryWrong={() => run(() => start({ retrySessionId: session.id }))}
                restart={() => run(() => start({ restart: true }))}
              />
            ) : session.question ? (
              <PracticeQuestion
                session={session}
                copy={copy}
                language={language}
                format={format}
                locked={disabled}
                answer={(selectedAnswer) =>
                  progress('answer', {
                    selectedAnswer,
                    questionVersion: session.question.version,
                  })
                }
                next={() => progress('next')}
                bookmark={bookmark}
              />
            ) : (
              <p className="rounded-box border border-base-300 bg-base-100 p-5">{copy.empty}</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

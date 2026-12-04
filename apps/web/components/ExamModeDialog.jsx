'use client';

import { BookOpen, Play } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useLanguage } from './LanguageProvider';

const labels = {
  bn: {
    title: 'মোড বেছে নিন',
    exam: 'পরীক্ষা মোড',
    practice: 'অনুশীলন মোড',
    cancel: 'বাতিল',
    back: 'পেছনে যান',
    hint: 'নিজের গতিতে অনুশীলন করুন এবং প্রতি প্রশ্নের উত্তর ও ব্যাখ্যা দেখুন।',
    directHint:
      'অনুশীলনে সঙ্গে সঙ্গে উত্তর ও ব্যাখ্যা দেখুন। পরীক্ষায় প্রশ্নপ্রতি ৬০ সেকেন্ড বরাদ্দ থাকে, আর ফলাফল দেখা যায় শেষে।',
    customHint:
      'পরীক্ষা মোডে আপনার ফিল্টার ও সময়সীমা প্রযোজ্য। অনুশীলন মোডে নির্বাচিত সাবটপিকের প্রশ্ন থাকবে।',
    pick: 'অনুশীলনের জন্য একটি সাবটপিক বেছে নিন।',
    chapter: 'অধ্যায়',
    topic: 'টপিক',
    subtopic: 'সাবটপিক',
    select: 'বেছে নিন',
    empty: 'এই অংশে অনুশীলনের জন্য কোনো সাবটপিক পাওয়া যায়নি।',
    loading: 'সাবটপিক লোড হচ্ছে…',
    error: 'সাবটপিক লোড করা যায়নি।',
    retry: 'আবার চেষ্টা করুন',
    start: 'অনুশীলন শুরু করুন',
  },
  en: {
    title: 'Choose a mode',
    exam: 'Exam Mode',
    practice: 'Practice Mode',
    cancel: 'Cancel',
    back: 'Back',
    hint: 'Learn at your own pace with feedback after each question.',
    directHint:
      'Practice gives immediate feedback. Exam Mode allows 60 seconds per question in total and shows results at the end.',
    customHint:
      'Exam Mode uses your filters and time limit. Practice Mode uses the selected subtopic’s questions.',
    pick: 'Choose a subtopic for practice.',
    chapter: 'Chapter',
    topic: 'Topic',
    subtopic: 'Subtopic',
    select: 'Select',
    empty: 'No subtopics are available for practice in this section.',
    loading: 'Loading subtopics…',
    error: 'Could not load subtopics.',
    retry: 'Try again',
    start: 'Start practice',
  },
};

const practiceHref = (id) => `/student/learn-practice/${id}`;

function ScopeSelect({ label, placeholder, options, value, onChange, language }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <select
        className="select w-full"
        value={value}
        disabled={!options.length}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((item) => (
          <option key={item._id} value={item._id}>
            {item.name?.[language] || item.name?.bn || item.name?.en || item.title}
          </option>
        ))}
      </select>
    </label>
  );
}

function PracticeScope({ selection, tree, copy, language, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [chapterId, setChapterId] = useState(selection.chapterId || '');
  const [topicId, setTopicId] = useState(selection.topicId || '');
  const [subtopicId, setSubtopicId] = useState('');

  useEffect(() => {
    if (tree) return;
    const controller = new AbortController();
    api('/syllabus/tree', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setData(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [tree, attempt]);

  if (error) {
    return (
      <div role="alert" className="my-4 flex flex-wrap items-center gap-3 text-sm">
        {copy.error}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            setError(false);
            setAttempt((value) => value + 1);
          }}
        >
          {copy.retry}
        </button>
      </div>
    );
  }
  const syllabus = tree || data;
  if (!syllabus)
    return (
      <p role="status" className="my-4 text-sm">
        {copy.loading}
      </p>
    );

  const chapters = syllabus.filter(
    (chapter) =>
      (!selection.chapterId || chapter._id === selection.chapterId) &&
      chapter.topics.some(
        (topic) =>
          (!selection.topicId || topic._id === selection.topicId) &&
          topic.subtopics.some((subtopic) => subtopic.questionCount)
      )
  );
  const chapter =
    chapters.find((item) => item._id === chapterId) || (selection.topicId ? chapters[0] : null);
  const topics =
    chapter?.topics.filter(
      (topic) =>
        (!selection.topicId || topic._id === selection.topicId) &&
        topic.subtopics.some((subtopic) => subtopic.questionCount)
    ) || [];
  const subtopics =
    topics
      .find((item) => item._id === topicId)
      ?.subtopics.filter((subtopic) => subtopic.questionCount) || [];

  if (!chapters.length) return <p className="my-4 text-sm">{copy.empty}</p>;
  return (
    <div className="my-4 space-y-3">
      <p className="text-sm">{copy.pick}</p>
      {!selection.chapterId && !selection.topicId && (
        <ScopeSelect
          label={copy.chapter}
          placeholder={copy.select}
          options={chapters}
          value={chapterId}
          language={language}
          onChange={(value) => {
            setChapterId(value);
            setTopicId('');
            setSubtopicId('');
          }}
        />
      )}
      {!selection.topicId && (
        <ScopeSelect
          label={copy.topic}
          placeholder={copy.select}
          options={topics}
          value={topicId}
          language={language}
          onChange={(value) => {
            setTopicId(value);
            setSubtopicId('');
          }}
        />
      )}
      <ScopeSelect
        label={copy.subtopic}
        placeholder={copy.select}
        options={subtopics}
        value={subtopicId}
        language={language}
        onChange={setSubtopicId}
      />
      {subtopicId && (
        <Link href={practiceHref(subtopicId)} onClick={onClose} className="btn btn-primary">
          {copy.start}
        </Link>
      )}
    </div>
  );
}

export default function ExamModeDialog({ selection, tree, onClose, onChooseMode }) {
  const { language } = useLanguage();
  const copy = labels[language];
  const dialogRef = useRef(null);
  const backRef = useRef(null);
  const titleId = useId();
  const [pickingScope, setPickingScope] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (selection && !dialog.open) dialog.showModal();
    if (!selection && dialog.open) dialog.close();
  }, [selection]);

  useEffect(() => {
    if (pickingScope) backRef.current?.focus();
  }, [pickingScope]);

  const close = () => {
    setPickingScope(false);
    onClose();
  };
  const chooseMode = (mode) => {
    close();
    onChooseMode(mode);
  };

  return (
    <dialog ref={dialogRef} className="modal" aria-labelledby={titleId} onClose={close}>
      <div className="modal-box">
        <h2 id={titleId} className="text-lg font-bold">
          {copy.title}
        </h2>
        {selection?.label && <p className="mt-2 break-words text-sm">{selection.label}</p>}
        {selection && pickingScope ? (
          <>
            <PracticeScope
              selection={selection}
              tree={tree}
              copy={copy}
              language={language}
              onClose={close}
            />
            <button
              ref={backRef}
              type="button"
              className="btn btn-ghost"
              onClick={() => setPickingScope(false)}
            >
              {copy.back}
            </button>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm">
              {onChooseMode ? copy.directHint : selection?.customExam ? copy.customHint : copy.hint}
            </p>
            {selection && (
              <div className="modal-action flex-wrap">
                <button type="button" autoFocus className="btn btn-ghost" onClick={close}>
                  {copy.cancel}
                </button>
                {onChooseMode ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-primary"
                    onClick={() => chooseMode('practice')}
                  >
                    <BookOpen size={16} aria-hidden="true" /> {copy.practice}
                  </button>
                ) : selection.subtopicId ? (
                  <Link
                    className="btn btn-outline btn-primary"
                    href={practiceHref(selection.subtopicId)}
                    onClick={close}
                  >
                    <BookOpen size={16} aria-hidden="true" /> {copy.practice}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline btn-primary"
                    onClick={() => setPickingScope(true)}
                  >
                    <BookOpen size={16} aria-hidden="true" /> {copy.practice}
                  </button>
                )}
                {onChooseMode ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => chooseMode('exam')}
                  >
                    <Play size={16} aria-hidden="true" /> {copy.exam}
                  </button>
                ) : (
                  <Link className="btn btn-primary" href={selection.examHref} onClick={close}>
                    <Play size={16} aria-hidden="true" /> {copy.exam}
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}

export function ExamLaunchButton({ href, children, ...props }) {
  const [selection, setSelection] = useState(null);

  const open = () => {
    const params = new URLSearchParams(href.split('?')[1]);
    setSelection({
      examHref: href,
      chapterId: params.get('chapterId'),
      topicId: params.get('topicId'),
      subtopicId: params.get('subtopicId'),
    });
  };

  return (
    <>
      <button {...props} type="button" aria-haspopup="dialog" onClick={open}>
        {children}
      </button>
      <ExamModeDialog selection={selection} onClose={() => setSelection(null)} />
    </>
  );
}

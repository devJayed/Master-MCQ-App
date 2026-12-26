'use client';

import { useEffect, useMemo, useState } from 'react';
import { Eye, Pencil, Save, Search, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { DirectQuestionPaper, directBoardTitle } from './DirectQuestionPaper';
import { RichContent } from './RichContent';
import AppModal from './AppModal';
import Pagination from './Pagination';

const pageSize = 10;
const yearLabel = (year) => year.toLocaleString('bn-BD', { useGrouping: false });
const optionLabels = ['ক', 'খ', 'গ', 'ঘ'];
function searchableValue(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(searchableValue).join(' ');
  if (value && typeof value === 'object')
    return Object.values(value).map(searchableValue).join(' ');
  return '';
}

function searchablePaper(paper) {
  return [
    paper.board,
    paper.year,
    ...paper.questions.flatMap((question) => [
      question.number,
      question.question,
      question.options,
      question.explanation,
      question.tags,
    ]),
  ]
    .map(searchableValue)
    .join(' ')
    .toLocaleLowerCase();
}

const asBanglaContent = (value) => ({
  bn: Array.isArray(value) ? value : [{ type: 'text', text: value || '' }],
});

function editableContent(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((block) => block?.type === 'text')) {
    return value.map((block) => block.text || '').join('\n');
  }
  return JSON.stringify(value ?? '', null, 2);
}

function parseContent(value, original) {
  const trimmed = value.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      throw new Error('রিচ কনটেন্টের JSON বিন্যাসটি সঠিক নয়।');
    }
  }
  return Array.isArray(original) ? [{ type: 'text', text: value }] : value;
}

function QuestionEditForm({ question, paperId, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => ({
    question: editableContent(question.question),
    options: question.options.map(editableContent),
    explanation: editableContent(question.explanation),
    correctOption: String(question.correctOption),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const replacement = {
        ...question,
        question: parseContent(draft.question, question.question),
        options: draft.options.map((option, index) =>
          parseContent(option, question.options[index])
        ),
        explanation: parseContent(draft.explanation, question.explanation),
        correctOption: Number(draft.correctOption),
      };
      const result = await api(`/direct-questions/${paperId}/questions/${question.number}`, {
        method: 'PATCH',
        body: JSON.stringify({ question: replacement }),
      });
      onSaved(result.paper);
      onClose();
    } catch (requestError) {
      setError(requestError.message || 'প্রশ্ন সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={save}
      className="mt-3 space-y-3 rounded-box border border-primary/30 bg-base-200/40 p-3"
    >
      <label className="block">
        <span className="mb-1 block font-medium">প্রশ্ন</span>
        <textarea
          className="textarea min-h-24 w-full"
          required
          value={draft.question}
          onChange={(event) => setDraft({ ...draft, question: event.target.value })}
        />
      </label>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-medium">অপশনসমূহ</legend>
        {draft.options.map((option, index) => (
          <label key={index} className="block">
            <span className="mb-1 block">({optionLabels[index]})</span>
            <textarea
              className="textarea min-h-20 w-full"
              required
              value={option}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  options: draft.options.map((current, item) =>
                    item === index ? event.target.value : current
                  ),
                })
              }
            />
          </label>
        ))}
      </fieldset>
      <label className="grid max-w-xs gap-1">
        <span className="font-medium">সঠিক উত্তর</span>
        <select
          className="select w-full"
          value={draft.correctOption}
          onChange={(event) => setDraft({ ...draft, correctOption: event.target.value })}
        >
          {optionLabels.map((label, index) => (
            <option key={label} value={index}>
              ({label})
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">ব্যাখ্যা</span>
        <textarea
          className="textarea min-h-24 w-full"
          value={draft.explanation}
          onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}
        />
        <span className="mt-1 block text-xs text-base-content/65">
          ছবি, সমীকরণ বা অন্য রিচ ব্লক থাকলে JSON array আকারে সম্পাদনা করুন।
        </span>
      </label>
      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          <Save size={15} />
          {busy ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onClose}>
          <X size={15} />
          বাতিল
        </button>
      </div>
    </form>
  );
}

export default function DirectMcqManagement() {
  const [state, setState] = useState({ papers: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [board, setBoard] = useState('');
  const [year, setYear] = useState('');
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState(null);
  const [editingPaper, setEditingPaper] = useState(null);
  const [editingQuestion, setEditingQuestion] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [feedback, setFeedback] = useState('');

  const papers = state.papers ?? [];
  const boards = [...new Set(papers.map((paper) => paper.board))].sort((a, b) =>
    a.localeCompare(b)
  );
  const years = [...new Set(papers.map((paper) => paper.year))].sort((a, b) => b - a);
  const results = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return papers.filter(
      (paper) =>
        (!board || paper.board === board) &&
        (!year || String(paper.year) === year) &&
        (!query || searchablePaper(paper).includes(query))
    );
  }, [papers, search, board, year]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(results.length / pageSize)));
  const visiblePapers = results.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    const controller = new AbortController();
    api('/direct-questions/manage', { signal: controller.signal })
      .then(({ papers }) => {
        if (!controller.signal.aborted) setState({ papers, error: '' });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setState({ papers: null, error: error.message || 'প্রশ্ন আনা যায়নি।' });
      });
    return () => controller.abort();
  }, [attempt]);

  function updatePaper(updated) {
    setState((current) => ({
      ...current,
      papers: current.papers.map((paper) => (paper._id === updated._id ? updated : paper)),
    }));
    setViewing((current) => (current?._id === updated._id ? updated : current));
  }

  async function deletePaper(paper) {
    if (busyId || !paper) return;
    setBusyId(paper._id);
    setFeedback('');
    try {
      await api(`/direct-questions/${paper._id}`, { method: 'DELETE' });
      setState((current) => ({
        ...current,
        papers: current.papers.filter((item) => item._id !== paper._id),
      }));
      setFeedback(
        `${directBoardTitle(paper.board)} · ${yearLabel(paper.year)} প্রশ্নপত্র মুছে ফেলা হয়েছে।`
      );
      setDeleteError('');
      setDeleteTarget(null);
      if (viewing?._id === paper._id) setViewing(null);
      if (editingPaper?._id === paper._id) {
        setEditingPaper(null);
        setEditingQuestion(null);
      }
    } catch (error) {
      setDeleteError(error.message || 'প্রশ্নপত্র মুছে ফেলা যায়নি।');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-4" lang="bn" aria-labelledby="direct-mcq-title">
      <h2 id="direct-mcq-title" className="text-xl font-bold">
        ডিরেক্ট বোর্ড MCQ প্রশ্ন
      </h2>
      {feedback && (
        <p className="alert alert-info" role="status">
          {feedback}
        </p>
      )}
      {state.error ? (
        <div className="alert alert-error" role="alert">
          <span>{state.error}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setState({ papers: null, error: '' });
              setAttempt((value) => value + 1);
            }}
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      ) : !state.papers ? (
        <div className="skeleton h-24 w-full" role="status">
          <span className="sr-only">প্রশ্ন আনা হচ্ছে…</span>
        </div>
      ) : state.papers.length === 0 ? (
        <p className="rounded-box border border-dashed border-base-300 p-8 text-center">
          কোনো MCQ প্রশ্নপত্র নেই।
        </p>
      ) : (
        <>
          <fieldset className="grid min-w-0 gap-3 rounded-box border border-base-300 bg-base-100 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="sr-only">প্রশ্নপত্র খুঁজুন ও ফিল্টার করুন</legend>
            <label className="grid min-w-0 gap-1">
              <span className="font-medium">প্রশ্ন খুঁজুন</span>
              <span className="input input-bordered flex w-full items-center gap-2">
                <Search size={16} aria-hidden="true" />
                <input
                  className="grow"
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="প্রশ্নের লেখা, বোর্ড বা বছর"
                />
              </span>
            </label>
            <label className="grid min-w-0 gap-1">
              <span className="font-medium">বোর্ড</span>
              <select
                className="select select-bordered w-full"
                value={board}
                onChange={(event) => {
                  setBoard(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">সব বোর্ড</option>
                {boards.map((value) => (
                  <option key={value} value={value}>
                    {directBoardTitle(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1">
              <span className="font-medium">পরীক্ষার বছর</span>
              <select
                className="select select-bordered w-full"
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">সব বছর</option>
                {years.map((value) => (
                  <option key={value} value={value}>
                    {yearLabel(value)}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          {results.length ? (
            <ul className="space-y-2">
              {visiblePapers.map((paper) => (
                <li
                  key={paper._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-base-300 bg-base-100 p-3 sm:p-4"
                >
                  <div>
                    <h3 className="font-semibold">{directBoardTitle(paper.board)}</h3>
                    <p className="text-sm text-base-content/70">
                      {yearLabel(paper.year)} · {paper.questions.length.toLocaleString('bn-BD')}টি
                      প্রশ্ন
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="প্রশ্ন দেখুন"
                      aria-label={`${directBoardTitle(paper.board)} ${paper.year} প্রশ্ন দেখুন`}
                      onClick={() => setViewing(viewing?._id === paper._id ? null : paper)}
                    >
                      <Eye size={17} />
                    </button>
                    <button
                      type="button"
                      className={`btn btn-ghost btn-sm ${editingPaper?._id === paper._id ? 'btn-active' : ''}`}
                      title="প্রশ্ন সম্পাদনা"
                      aria-label={`${directBoardTitle(paper.board)} ${paper.year} প্রশ্ন সম্পাদনা`}
                      onClick={() => {
                        setEditingPaper(editingPaper?._id === paper._id ? null : paper);
                        setEditingQuestion(null);
                      }}
                    >
                      <Pencil size={17} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-error"
                      title="প্রশ্নপত্র মুছুন"
                      aria-label={`${directBoardTitle(paper.board)} ${paper.year} প্রশ্নপত্র মুছুন`}
                      disabled={busyId === paper._id}
                      onClick={() => {
                        setDeleteError('');
                        setDeleteTarget(paper);
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p
              className="rounded-box border border-dashed border-base-300 p-8 text-center"
              role="status"
            >
              কোনো MCQ প্রশ্ন অনুসন্ধানের সঙ্গে মেলেনি।
            </p>
          )}
          {results.length > pageSize && (
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={results.length}
              onPageChange={setPage}
              language="bn"
            />
          )}
        </>
      )}

      <AppModal
        open={Boolean(viewing)}
        title={viewing ? `${directBoardTitle(viewing.board)} · ${yearLabel(viewing.year)}` : ''}
        eyebrow="প্রশ্নপত্র দেখুন"
        onClose={() => setViewing(null)}
        size="max-w-5xl"
      >
        {viewing && <DirectQuestionPaper paper={viewing} showAnswers showMetadata />}
      </AppModal>

      <AppModal
        open={Boolean(editingPaper)}
        title={
          editingPaper
            ? `${directBoardTitle(editingPaper.board)} · ${yearLabel(editingPaper.year)}`
            : ''
        }
        eyebrow="প্রশ্ন সম্পাদনা"
        onClose={() => {
          setEditingPaper(null);
          setEditingQuestion(null);
        }}
        size="max-w-5xl"
      >
        {editingPaper && (
          <div className="space-y-3">
            <p className="text-sm text-base-content/70">
              প্রশ্ন, অপশন, সঠিক উত্তর এবং ব্যাখ্যা দেখতে বা পরিবর্তন করতে প্রতিটি প্রশ্নের পাশে
              সম্পাদনা আইকনে চাপ দিন।
            </p>
            {editingPaper.questions.map((question) => (
              <article key={question.number} className="rounded-box border border-base-300 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      প্রশ্ন {question.number.toLocaleString('bn-BD')}
                    </p>
                    <div className="mt-2">
                      <RichContent content={asBanglaContent(question.question)} language="bn" />
                    </div>
                    <ol className="mt-2 grid gap-1 sm:grid-cols-2">
                      {question.options.map((option, index) => (
                        <li key={index} className="flex gap-2">
                          <span>({optionLabels[index]})</span>
                          <RichContent content={asBanglaContent(option)} language="bn" />
                        </li>
                      ))}
                    </ol>
                    <p className="mt-2 text-sm">
                      <strong>সঠিক উত্তর:</strong> ({optionLabels[question.correctOption]})
                    </p>
                    <div className="mt-1 text-sm">
                      <strong>ব্যাখ্যা:</strong>{' '}
                      <RichContent content={asBanglaContent(question.explanation)} language="bn" />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    title="এই প্রশ্ন সম্পাদনা"
                    aria-label={`প্রশ্ন ${question.number} সম্পাদনা`}
                    onClick={() =>
                      setEditingQuestion(
                        editingQuestion === question.number ? null : question.number
                      )
                    }
                  >
                    <Pencil size={16} />
                  </button>
                </div>
                {editingQuestion === question.number && (
                  <QuestionEditForm
                    key={`${editingPaper._id}-${question.number}`}
                    paperId={editingPaper._id}
                    question={question}
                    onClose={() => setEditingQuestion(null)}
                    onSaved={(updated) => {
                      updatePaper(updated);
                      setEditingPaper(updated);
                    }}
                  />
                )}
              </article>
            ))}
          </div>
        )}
      </AppModal>

      <AppModal
        open={Boolean(deleteTarget)}
        title="সম্পূর্ণ প্রশ্নপত্র মুছবেন?"
        eyebrow="মুছে ফেলার নিশ্চয়তা"
        onClose={() => {
          if (!busyId) setDeleteTarget(null);
        }}
        size="max-w-lg"
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={Boolean(busyId)}
            >
              বাতিল
            </button>
            <button
              type="button"
              className="btn btn-error"
              onClick={() => deletePaper(deleteTarget)}
              disabled={Boolean(busyId)}
            >
              {busyId ? 'মুছে ফেলা হচ্ছে…' : 'প্রশ্নপত্র মুছুন'}
            </button>
          </>
        }
      >
        {deleteTarget && (
          <>
            <p className="leading-7">
              {directBoardTitle(deleteTarget.board)} · {yearLabel(deleteTarget.year)} সালের{' '}
              <strong>{deleteTarget.questions.length.toLocaleString('bn-BD')}টি</strong> MCQ প্রশ্ন
              এবং সংশ্লিষ্ট উদ্দীপক স্থায়ীভাবে মুছে যাবে।
            </p>
            {deleteError && (
              <p className="alert alert-error mt-4" role="alert">
                {deleteError}
              </p>
            )}
          </>
        )}
      </AppModal>
    </section>
  );
}

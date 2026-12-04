'use client';

import { BookOpen, Play, RefreshCw, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { DirectQuestionPaper, directBoardLabel } from '../../../components/DirectQuestionPaper';
import DirectQuestionSession from '../../../components/DirectQuestionSession';
import ExamModeDialog from '../../../components/ExamModeDialog';
import Pagination from '../../../components/Pagination';
import ProtectedRoute from '../../../components/ProtectedRoute';
import { api } from '../../../lib/api';

const entriesPerPage = 10;
const yearLabel = (year) => year.toLocaleString('bn-BD', { useGrouping: false });
const boardOrder = [
  'dhaka',
  'mymensingh',
  'rajshahi',
  'dinajpur',
  'cumilla',
  'chattogram',
  'sylhet',
  'jashore',
  'barishal',
];
const boardRank = new Map(boardOrder.map((board, index) => [board, index]));
const compareBoards = (a, b) =>
  (boardRank.get(a) ?? boardOrder.length) - (boardRank.get(b) ?? boardOrder.length) ||
  directBoardLabel(a).localeCompare(directBoardLabel(b), 'bn-BD');

function LoadError({ message, error, retry }) {
  const status = error.status;
  const signIn = status === 401;
  const detail = signIn
    ? 'আপনার সেশন যাচাই করা যায়নি। আবার লগইন করুন।'
    : error instanceof TypeError
      ? 'সার্ভারের সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
      : status === 403
        ? 'আপনার অ্যাকাউন্ট থেকে এই প্রশ্নপত্র দেখা যাচ্ছে না।'
        : message;

  return (
    <div className="alert alert-error mt-7 flex flex-wrap justify-between" role="alert">
      <p>
        {detail}
        {status && !signIn ? ` (HTTP ${status})` : ''}
      </p>
      {signIn ? (
        <Link href="/login?next=%2Fstudent%2Fdirect-questions" className="btn btn-sm">
          লগইন করুন
        </Link>
      ) : (
        <button type="button" className="btn btn-sm" onClick={retry}>
          <RefreshCw size={14} aria-hidden="true" /> আবার চেষ্টা করুন
        </button>
      )}
    </div>
  );
}

function Loading({ label }) {
  return (
    <div className="mt-7 skeleton h-24 w-full" role="status">
      <span className="sr-only">{label}</span>
    </div>
  );
}

function EmptyState({ children }) {
  return (
    <div className="mt-7 rounded-box border border-dashed border-base-300 bg-base-100 p-8 text-center">
      <BookOpen className="mx-auto text-base-content/40" aria-hidden="true" />
      <p className="mt-3 text-sm">{children}</p>
    </div>
  );
}

function PaperBrowser({ papers, year, board, title, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="direct-paper-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-box max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl p-0">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-base-300 bg-base-100 p-4 sm:p-5">
          <h2 id="direct-paper-title" className="font-display text-xl font-bold">
            {title}
          </h2>
          <button
            type="button"
            autoFocus
            className="btn btn-circle btn-ghost btn-sm shrink-0"
            aria-label="বন্ধ করুন"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="space-y-8 p-4 sm:p-5">
          {papers.map((paper) => (
            <DirectQuestionPaper
              key={paper._id}
              paper={paper}
              headingPrefix={
                paper.board !== board || String(paper.year) !== year ? 'উৎস প্রশ্নপত্র' : undefined
              }
            />
          ))}
        </div>
      </div>
    </dialog>
  );
}

function QuestionPaperView({ year, board, view, setView, mode, setMode, locked }) {
  const [request, setRequest] = useState({ papers: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const startButton = useRef(null);
  const browseButton = useRef(null);
  const restoreFocus = useRef(null);
  const title = `${directBoardLabel(board)} বোর্ড ${yearLabel(year)}`;

  useEffect(() => {
    if (view || mode || !restoreFocus.current) return;
    restoreFocus.current.current?.focus();
    restoreFocus.current = null;
  }, [view, mode]);

  useEffect(() => {
    if (!view || request.papers || request.failed) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ year, board });
    api(`/direct-questions/filter?${query}`, { signal: controller.signal })
      .then(({ papers }) => {
        if (!controller.signal.aborted) setRequest({ papers, failed: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setRequest({ papers: null, failed: error });
      });
    return () => controller.abort();
  }, [year, board, attempt, view, request.papers, request.failed]);

  const count = request.papers?.reduce((total, paper) => total + paper.questions.length, 0);
  const loading = Boolean(view && !request.papers && !request.failed);

  const open = (nextView) => {
    if (loading) return;
    if (request.failed) setRequest({ papers: null, failed: false });
    setView(nextView);
  };

  if (mode) {
    return (
      <DirectQuestionSession
        papers={request.papers}
        mode={mode}
        title={title}
        onExit={() => {
          restoreFocus.current = startButton;
          setMode(null);
        }}
      />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
          <BookOpen size={19} aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 font-display text-lg font-bold">{title}</h2>
        <div className="flex w-full flex-wrap justify-end gap-2 sm:ml-auto sm:w-auto">
          <button
            ref={browseButton}
            type="button"
            className="btn btn-outline btn-primary btn-sm"
            aria-haspopup="dialog"
            aria-label={`প্রশ্ন দেখুন · ${title}`}
            aria-disabled={loading}
            disabled={locked}
            onClick={() => open('browse')}
          >
            {count ? `${yearLabel(count)}টি প্রশ্ন` : 'প্রশ্ন দেখুন'}
          </button>
          <button
            ref={startButton}
            type="button"
            className="btn btn-primary btn-sm"
            aria-haspopup="dialog"
            aria-label={`স্টার্ট এক্সাম · ${title}`}
            aria-disabled={loading}
            disabled={locked}
            onClick={() => open('modes')}
          >
            <Play size={15} aria-hidden="true" /> স্টার্ট এক্সাম
          </button>
        </div>
      </div>
      {loading && (
        <p className="mt-2 text-sm" role="status">
          প্রশ্ন লোড হচ্ছে…
        </p>
      )}
      {view && request.failed && (
        <LoadError
          message="প্রশ্ন লোড করা যায়নি।"
          error={request.failed}
          retry={() => {
            setRequest({ papers: null, failed: false });
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {view && count === 0 && (
        <p className="mt-2 text-sm" role="status">
          এই বছর ও বোর্ডের জন্য কোনো প্রকাশিত প্রশ্ন পাওয়া যায়নি।
        </p>
      )}
      {view === 'browse' && count > 0 && (
        <PaperBrowser
          papers={request.papers}
          year={String(year)}
          board={board}
          title={title}
          onClose={() => {
            restoreFocus.current = browseButton;
            setView(null);
          }}
        />
      )}
      {view === 'modes' && count > 0 && (
        <ExamModeDialog
          selection={{ label: title }}
          onClose={() => {
            restoreFocus.current = startButton;
            setView(null);
          }}
          onChooseMode={setMode}
        />
      )}
    </>
  );
}

function DirectQuestions() {
  const [catalog, setCatalog] = useState({ filters: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const [year, setYear] = useState('');
  const [board, setBoard] = useState('');
  const [mode, setMode] = useState(null);
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api('/direct-questions', { signal: controller.signal })
      .then(({ filters }) => {
        if (!controller.signal.aborted) setCatalog({ filters, failed: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setCatalog({ filters: null, failed: error });
      });
    return () => controller.abort();
  }, [attempt]);

  const filters = catalog.filters ?? [];
  const boards = [...new Set(filters.map((filter) => filter.board))].sort(compareBoards);
  const boardEntries = filters.filter((entry) => !board || entry.board === board);
  const years = [...new Set(boardEntries.map((entry) => entry.year))].sort((a, b) => b - a);
  const entries = boardEntries
    .filter((entry) => !year || String(entry.year) === year)
    .sort((a, b) => b.year - a.year || compareBoards(a.board, b.board));
  const visibleEntries = entries.slice((page - 1) * entriesPerPage, page * entriesPerPage);

  const changePage = (nextPage) => {
    setPage(nextPage);
    setSelection(null);
  };

  return (
    <div className="mx-auto max-w-5xl p-5 md:p-10" lang="bn">
      <header>
        <p className="text-[10px] font-bold tracking-[.18em] text-base-content/55">
          এইচএসসি আইসিটি · বোর্ড প্রশ্ন
        </p>
        <h1 className="mt-2 font-display text-4xl font-bold">ডিরেক্ট বোর্ড প্রশ্ন</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-base-content/70">
          বোর্ড ও বছর দিয়ে প্রশ্নপত্র খুঁজুন। প্রশ্ন দেখুন অথবা অনুশীলন বা পরীক্ষা শুরু করুন।
        </p>
      </header>
      {catalog.failed ? (
        <LoadError
          message="প্রশ্নপত্রের তালিকা লোড করা যায়নি।"
          error={catalog.failed}
          retry={() => {
            setCatalog({ filters: null, failed: false });
            setAttempt((count) => count + 1);
          }}
        />
      ) : !catalog.filters ? (
        <Loading label="প্রশ্নপত্রের তালিকা লোড হচ্ছে…" />
      ) : filters.length === 0 ? (
        <EmptyState>এখনো কোনো বোর্ড প্রশ্ন প্রকাশিত হয়নি।</EmptyState>
      ) : (
        <>
          <fieldset
            disabled={Boolean(mode)}
            className="mt-7 grid min-w-0 gap-4 rounded-box border border-base-300 bg-base-100 p-4 shadow-sm sm:grid-cols-2"
          >
            <legend className="sr-only">প্রশ্নপত্র বেছে নিন</legend>
            <label className="grid min-w-0 gap-1">
              <span className="font-medium">বোর্ড</span>
              <select
                className="select w-full"
                value={board}
                onChange={(event) => {
                  setBoard(event.target.value);
                  setYear('');
                  changePage(1);
                }}
              >
                <option value="">সব বোর্ড</option>
                {boards.map((value) => (
                  <option key={value} value={value}>
                    {directBoardLabel(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1">
              <span className="font-medium">বছর</span>
              <select
                className="select w-full"
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  changePage(1);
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
          <section
            className="mt-7 rounded-box border border-base-300 bg-base-100 shadow-sm"
            aria-label="বোর্ড প্রশ্নপত্র"
          >
            <ul className="divide-y divide-base-300">
              {visibleEntries.map(({ year: paperYear, board: paperBoard }) => {
                const key = `${paperYear}-${paperBoard}`;
                return (
                  <li key={key} className="p-4">
                    <QuestionPaperView
                      year={paperYear}
                      board={paperBoard}
                      locked={Boolean(mode)}
                      view={selection?.key === key ? selection.view : null}
                      setView={(view) => setSelection(view ? { key, view } : null)}
                      mode={mode?.key === key ? mode.value : null}
                      setMode={(value) => setMode(value ? { key, value } : null)}
                    />
                  </li>
                );
              })}
            </ul>
            {entries.length > entriesPerPage && (
              <Pagination
                page={page}
                pageSize={entriesPerPage}
                total={entries.length}
                language="bn"
                disabled={Boolean(mode)}
                onPageChange={changePage}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default function DirectQuestionsPage() {
  return (
    <ProtectedRoute>
      <DirectQuestions />
    </ProtectedRoute>
  );
}

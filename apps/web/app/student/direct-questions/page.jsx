'use client';

import { BookOpen, Play, RefreshCw, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  DirectQuestionPaper,
  directBoardLabel,
  directBoardTitle,
} from '../../../components/DirectQuestionPaper';
import ExamModeDialog from '../../../components/ExamModeDialog';
import Pagination from '../../../components/Pagination';
import ProtectedRoute from '../../../components/ProtectedRoute';
import WrittenQuestionPaper, {
  RichWrittenPaper,
  TranscribedQuestionPaper,
} from '../../../components/WrittenQuestionPaper';
import { api } from '../../../lib/api';
import { writtenQuestionPapers } from '../../../lib/writtenQuestionPapers';

const entriesPerPage = 10;
const yearLabel = (year) => year.toLocaleString('bn-BD', { useGrouping: false });
const boardOrder = [
  'all',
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

function PaperBrowser({ title, onClose, children }) {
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
        <div className="space-y-8 p-4 sm:p-5">{children}</div>
      </div>
    </dialog>
  );
}

function QuestionPaperView({ year, board, view, setView }) {
  const router = useRouter();
  const [request, setRequest] = useState({ papers: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const startButton = useRef(null);
  const browseButton = useRef(null);
  const restoreFocus = useRef(null);
  const title = `${directBoardTitle(board)} ${yearLabel(year)}`;

  useEffect(() => {
    if (view || !restoreFocus.current) return;
    restoreFocus.current.current?.focus();
    restoreFocus.current = null;
  }, [view]);

  useEffect(() => {
    if (view !== 'browse' || request.papers || request.failed) return;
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
  const loading = view === 'browse' && !request.papers && !request.failed;

  const open = (nextView) => {
    if (loading) return;
    if (request.failed) setRequest({ papers: null, failed: false });
    setView(nextView);
  };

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
            onClick={() => setView('modes')}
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
      {view === 'browse' && request.failed && (
        <LoadError
          message="প্রশ্ন লোড করা যায়নি।"
          error={request.failed}
          retry={() => {
            setRequest({ papers: null, failed: false });
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {view === 'browse' && count === 0 && (
        <p className="mt-2 text-sm" role="status">
          এই বছর ও বোর্ডের জন্য কোনো প্রকাশিত প্রশ্ন পাওয়া যায়নি।
        </p>
      )}
      {view === 'browse' && count > 0 && (
        <PaperBrowser
          title={title}
          onClose={() => {
            restoreFocus.current = browseButton;
            setView(null);
          }}
        >
          {request.papers.map((paper) => (
            <DirectQuestionPaper
              key={paper._id}
              paper={paper}
              headingPrefix={
                paper.board !== board || String(paper.year) !== String(year)
                  ? 'উৎস প্রশ্নপত্র'
                  : undefined
              }
            />
          ))}
        </PaperBrowser>
      )}
      {view === 'modes' && (
        <ExamModeDialog
          selection={{ label: title }}
          onClose={() => {
            restoreFocus.current = startButton;
            setView(null);
          }}
          onChooseMode={(mode) => {
            const query = new URLSearchParams({ year, board, mode });
            router.push(`/student/direct-questions/attempt?${query}`);
          }}
        />
      )}
    </>
  );
}

function WrittenPaperView({ paper, open, setOpen }) {
  const buttonRef = useRef(null);
  const restoreFocus = useRef(false);
  const readablePaper = useRef(null);
  const [copyFeedback, setCopyFeedback] = useState('');
  const hasReadableText = Boolean(paper.transcript || paper.questions);
  const title =
    paper.board === 'all'
      ? `All'${paper.year}`
      : `${directBoardTitle(paper.board)} ${yearLabel(paper.year)}`;

  useEffect(() => {
    if (open || !restoreFocus.current) return;
    buttonRef.current?.focus();
    restoreFocus.current = false;
  }, [open]);

  const copyPaper = async () => {
    try {
      await navigator.clipboard.writeText(paper.transcript || readablePaper.current.innerText);
      setCopyFeedback('প্রশ্নপত্র কপি হয়েছে।');
    } catch {
      setCopyFeedback('কপি করা যায়নি। লেখাটি নির্বাচন করে কপি করুন।');
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
          <BookOpen size={19} aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 font-display text-lg font-bold">{title}</h2>
        <div className="flex w-full justify-end sm:w-auto">
          <button
            ref={buttonRef}
            type="button"
            className="btn btn-outline btn-primary btn-sm"
            aria-haspopup="dialog"
            aria-label={`প্রশ্ন দেখুন · ${title}`}
            onClick={() => {
              setCopyFeedback('');
              setOpen(true);
            }}
          >
            প্রশ্ন দেখুন
          </button>
        </div>
      </div>
      {open && (
        <PaperBrowser
          title={title}
          onClose={() => {
            restoreFocus.current = true;
            setOpen(false);
          }}
        >
          {hasReadableText && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className="btn btn-outline btn-sm" onClick={copyPaper}>
                  {paper.format === 'html' ? 'HTML কপি করুন' : 'প্রশ্নপত্র কপি করুন'}
                </button>
                <span role="status" className="text-sm">
                  {copyFeedback}
                </span>
              </div>
              <div ref={readablePaper} className="select-text">
                {paper.format === 'html' && paper.transcript ? (
                  <RichWrittenPaper transcript={paper.transcript} />
                ) : paper.transcript ? (
                  <TranscribedQuestionPaper transcript={paper.transcript} />
                ) : (
                  <WrittenQuestionPaper paper={paper} />
                )}
              </div>
            </>
          )}
          {paper.pages?.length > 0 && (
            <details
              open={!hasReadableText}
              className="rounded-box border border-base-300 p-3 sm:p-4"
            >
              <summary className="cursor-pointer font-medium">মূল প্রশ্নপত্রের ছবি</summary>
              <ol className="mt-4 space-y-5">
                {paper.pages.map(({ url, width, height }, index) => {
                  const label = `পৃষ্ঠা ${yearLabel(index + 1)}`;
                  return (
                    <li
                      key={url}
                      className="rounded-box border border-base-300 bg-base-100 p-2 sm:p-4"
                    >
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block"
                        aria-label={`${label} বড় করে নতুন ট্যাবে দেখুন`}
                      >
                        <Image
                          src={url}
                          width={width}
                          height={height}
                          alt={`${title} লিখিত প্রশ্নপত্র, ${label}`}
                          className="mx-auto h-auto max-w-full bg-white"
                          unoptimized
                        />
                      </a>
                      <p className="mt-2 text-center text-sm text-base-content/70">{label}</p>
                    </li>
                  );
                })}
              </ol>
            </details>
          )}
        </PaperBrowser>
      )}
    </>
  );
}

function DirectQuestions() {
  const [type, setType] = useState('mcq');
  const written = type === 'written';
  const [catalog, setCatalog] = useState({ filters: null, failed: false });
  const [writtenCatalog, setWrittenCatalog] = useState({ papers: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  const [writtenAttempt, setWrittenAttempt] = useState(0);
  const [year, setYear] = useState('');
  const [board, setBoard] = useState('');
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState(null);

  useEffect(() => {
    if (written) return;
    const controller = new AbortController();
    api('/direct-questions', { signal: controller.signal })
      .then(({ filters }) => {
        if (!controller.signal.aborted) setCatalog({ filters, failed: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setCatalog({ filters: null, failed: error });
      });
    return () => controller.abort();
  }, [attempt, written]);

  useEffect(() => {
    if (!written) return;
    const controller = new AbortController();
    api('/direct-questions/written', { signal: controller.signal })
      .then(({ papers }) => {
        if (!controller.signal.aborted) setWrittenCatalog({ papers, failed: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setWrittenCatalog({ papers: null, failed: error });
      });
    return () => controller.abort();
  }, [written, writtenAttempt]);

  const filters = written
    ? [...writtenQuestionPapers, ...(writtenCatalog.papers ?? [])]
    : (catalog.filters ?? []);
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
          {written
            ? 'বোর্ড ও বছর দিয়ে লিখিত প্রশ্নপত্র খুঁজুন।'
            : 'বোর্ড ও বছর দিয়ে প্রশ্নপত্র খুঁজুন। প্রশ্ন দেখুন অথবা অনুশীলন বা পরীক্ষা শুরু করুন।'}
        </p>
      </header>
      <div className="join mt-5" role="group" aria-label="প্রশ্নের ধরন">
        {[
          ['mcq', 'এমসিকিউ'],
          ['written', 'লিখিত প্রশ্ন'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`btn join-item ${type === value ? 'btn-primary' : 'btn-outline'}`}
            aria-pressed={type === value}
            onClick={() => {
              if (type === value) return;
              setType(value);
              setBoard('');
              setYear('');
              changePage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {written && writtenCatalog.failed && (
        <LoadError
          message="ছবি থেকে যোগ করা লিখিত প্রশ্নপত্রের তালিকা লোড করা যায়নি।"
          error={writtenCatalog.failed}
          retry={() => {
            setWrittenCatalog({ papers: null, failed: false });
            setWrittenAttempt((count) => count + 1);
          }}
        />
      )}
      {written && !writtenCatalog.papers && !writtenCatalog.failed && (
        <Loading label="লিখিত প্রশ্নপত্রের তালিকা লোড হচ্ছে…" />
      )}
      {!written && catalog.failed ? (
        <LoadError
          message="প্রশ্নপত্রের তালিকা লোড করা যায়নি।"
          error={catalog.failed}
          retry={() => {
            setCatalog({ filters: null, failed: false });
            setAttempt((count) => count + 1);
          }}
        />
      ) : !written && !catalog.filters ? (
        <Loading label="প্রশ্নপত্রের তালিকা লোড হচ্ছে…" />
      ) : filters.length === 0 ? (
        <EmptyState>এখনো কোনো বোর্ড প্রশ্ন প্রকাশিত হয়নি।</EmptyState>
      ) : (
        <>
          <fieldset className="mt-7 grid min-w-0 gap-4 rounded-box border border-base-300 bg-base-100 p-4 shadow-sm sm:grid-cols-2">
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
                <option value="">যেকোনো বোর্ড</option>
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
              {visibleEntries.map((paper) => {
                const { year: paperYear, board: paperBoard } = paper;
                const key = `${paperYear}-${paperBoard}`;
                return (
                  <li key={key} className="p-4">
                    {written ? (
                      <WrittenPaperView
                        paper={paper}
                        open={selection?.key === key}
                        setOpen={(open) => setSelection(open ? { key } : null)}
                      />
                    ) : (
                      <QuestionPaperView
                        year={paperYear}
                        board={paperBoard}
                        view={selection?.key === key ? selection.view : null}
                        setView={(view) => setSelection(view ? { key, view } : null)}
                      />
                    )}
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

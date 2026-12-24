'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { directBoardLabel, directBoardTitle } from './DirectQuestionPaper';
import Pagination from './Pagination';
import { PublishedPaperEditor, writtenPath } from './WrittenQuestionReview';

const pageSize = 10;
const yearLabel = (year) => year.toLocaleString('bn-BD', { useGrouping: false });
const paperLabel = ({ board, year }) => `${directBoardTitle(board)} · ${yearLabel(year)}`;

function DeletePaperDialog({ paper, onClose, onDelete }) {
  const dialogRef = useRef(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function remove(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await api(`${writtenPath}/${paper._id}`, { method: 'DELETE' });
      onDelete(paper);
    } catch (requestError) {
      setError(requestError.message || 'প্রশ্নপত্রটি মুছতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="written-delete-title"
      aria-describedby="written-delete-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending.current) onClose();
      }}
    >
      <form className="modal-box space-y-4" onSubmit={remove}>
        <h2 id="written-delete-title" className="text-xl font-bold">
          সম্পূর্ণ লিখিত সেট মুছবেন?
        </h2>
        <p id="written-delete-description">
          {paperLabel(paper)} প্রশ্নপত্র, এর সব লিখিত প্রশ্ন ও পৃষ্ঠার ছবি প্রকাশিত তালিকা থেকে সরে
          যাবে।
        </p>
        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}
        {busy && <p role="status">প্রশ্নপত্রটি মুছে ফেলা হচ্ছে…</p>}
        <div className="modal-action flex-wrap gap-2">
          <button type="button" className="btn" autoFocus disabled={busy} onClick={onClose}>
            বাতিল করুন
          </button>
          <button type="submit" className="btn btn-error" disabled={busy}>
            সম্পূর্ণ সেট মুছুন
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function WrittenBoardManagement({ importHref }) {
  const [request, setRequest] = useState({ papers: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [board, setBoard] = useState('');
  const [year, setYear] = useState('');
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const [feedback, setFeedback] = useState('');
  const resultsRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    api(`${writtenPath}/manage`, { signal: controller.signal })
      .then(({ papers }) => {
        if (!controller.signal.aborted) setRequest({ papers, error: '' });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setRequest({ papers: null, error: error.message || 'প্রশ্নপত্রের তালিকা আনা যায়নি।' });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  const papers = request.papers ?? [];
  const boards = [...new Set(papers.map((paper) => paper.board))].sort((a, b) =>
    directBoardLabel(a).localeCompare(directBoardLabel(b), 'bn-BD')
  );
  const years = [...new Set(papers.map((paper) => paper.year))].sort((a, b) => b - a);
  const results = papers.filter(
    (paper) => (!board || paper.board === board) && (!year || String(paper.year) === year)
  );
  const currentPage = Math.min(page, Math.max(1, Math.ceil(results.length / pageSize)));
  const visible = results.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function updatePaper(updated) {
    setRequest((current) => ({
      ...current,
      papers: current.papers.map((paper) => (paper._id === updated._id ? updated : paper)),
    }));
  }

  function removePaper(paper) {
    const remaining = papers.filter(({ _id }) => _id !== paper._id);
    setRequest((current) => ({
      ...current,
      papers: current.papers.filter(({ _id }) => _id !== paper._id),
    }));
    if (!remaining.some((record) => record.board === board)) setBoard('');
    if (!remaining.some((record) => String(record.year) === year)) setYear('');
    setPage(currentPage);
    setDeleting(null);
    setFeedback(`${paperLabel(paper)} প্রশ্নপত্রটি মুছে ফেলা হয়েছে।`);
    requestAnimationFrame(() => resultsRef.current?.focus());
  }

  return (
    <main lang="bn" className="mx-auto max-w-6xl space-y-6 p-5 md:p-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">ডিরেক্ট বোর্ড প্রশ্ন</h1>
        <Link href={importHref} className="btn btn-outline btn-sm">
          প্রশ্নপত্র ইমপোর্ট
        </Link>
      </header>

      <section aria-labelledby="written-results-title" className="space-y-4">
        <h2 id="written-results-title" ref={resultsRef} tabIndex={-1} className="text-xl font-bold">
          প্রকাশিত লিখিত প্রশ্নপত্র (CQ)
        </h2>
        {feedback && (
          <p className="alert alert-success" role="status">
            {feedback}
          </p>
        )}
        {request.error ? (
          <div className="alert alert-error flex flex-wrap justify-between" role="alert">
            <p>{request.error}</p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setRequest({ papers: null, error: '' });
                setAttempt((value) => value + 1);
              }}
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : !request.papers ? (
          <div className="skeleton h-24 w-full" role="status">
            <span className="sr-only">প্রশ্নপত্রের তালিকা আনা হচ্ছে…</span>
          </div>
        ) : (
          <>
            {papers.length > 0 && (
              <fieldset className="grid min-w-0 gap-4 rounded-box border border-base-300 bg-base-100 p-4 sm:grid-cols-2">
                <legend className="sr-only">প্রশ্নপত্রের ফিল্টার</legend>
                <label className="grid min-w-0 gap-1">
                  <span className="font-medium">বোর্ড</span>
                  <select
                    className="select w-full"
                    value={board}
                    onChange={(event) => {
                      setBoard(event.target.value);
                      setPage(1);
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
                  <span className="font-medium">পরীক্ষার বছর</span>
                  <select
                    className="select w-full"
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
            )}
            {results.length ? (
              <ul className="space-y-3">
                {visible.map((paper) => (
                  <li
                    key={paper._id}
                    className="grid min-w-0 gap-2 rounded-box border border-base-300 bg-base-100 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
                  >
                    <PublishedPaperEditor paper={paper} manage onChange={updatePaper} />
                    <button
                      type="button"
                      className="btn btn-outline btn-error btn-sm justify-self-start sm:mt-2"
                      aria-label={`${paperLabel(paper)} সম্পূর্ণ সেট মুছুন`}
                      onClick={() => setDeleting(paper)}
                    >
                      সম্পূর্ণ সেট মুছুন
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p
                className="rounded-box border border-dashed border-base-300 p-8 text-center"
                role="status"
              >
                {papers.length
                  ? 'বাছাই করা বোর্ড ও বছরের কোনো প্রশ্নপত্র পাওয়া যায়নি।'
                  : 'কোনো প্রকাশিত লিখিত প্রশ্নপত্র পাওয়া যায়নি।'}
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
      </section>
      {deleting && (
        <DeletePaperDialog
          paper={deleting}
          onClose={() => setDeleting(null)}
          onDelete={removePaper}
        />
      )}
    </main>
  );
}

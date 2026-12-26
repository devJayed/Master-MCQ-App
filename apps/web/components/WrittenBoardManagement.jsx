'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Pencil, Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { directBoardLabel, directBoardTitle } from './DirectQuestionPaper';
import Pagination from './Pagination';
import AppModal from './AppModal';
import { PagePhoto, PublishedPaperEditor, writtenPath } from './WrittenQuestionReview';
import { RichWrittenPaper, TranscribedQuestionPaper } from './WrittenQuestionPaper';

const pageSize = 10;
const yearLabel = (year) => year.toLocaleString('bn-BD', { useGrouping: false });
const paperLabel = ({ board, year }) => `${directBoardTitle(board)} · ${yearLabel(year)}`;

function searchablePaperText(paper) {
  return [paper.board, paper.year, paper.transcript]
    .filter(Boolean)
    .join(' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .toLocaleLowerCase();
}

function PaperPreview({ paper }) {
  return (
    <div className="space-y-5">
      {paper.pages?.length > 0 && (
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="মূল প্রশ্নপত্রের ছবি">
          {paper.pages.map(({ url }, index) => (
            <li key={url}>
              <PagePhoto url={url} index={index} />
            </li>
          ))}
        </ol>
      )}
      {paper.format === 'html' ? (
        <RichWrittenPaper transcript={paper.transcript || ''} />
      ) : (
        <TranscribedQuestionPaper transcript={paper.transcript || ''} />
      )}
    </div>
  );
}

export default function WrittenBoardManagement({ importHref }) {
  const [request, setRequest] = useState({ papers: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [board, setBoard] = useState('');
  const [year, setYear] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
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
          setRequest({ papers: null, error: error.message || 'প্রশ্নপত্রের তালিকা আনা যায়নি।' });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  const papers = request.papers ?? [];
  const boards = [...new Set(papers.map((paper) => paper.board))].sort((a, b) =>
    directBoardLabel(a).localeCompare(directBoardLabel(b), 'bn-BD')
  );
  const years = [...new Set(papers.map((paper) => paper.year))].sort((a, b) => b - a);
  const results = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return papers.filter(
      (paper) =>
        (!board || paper.board === board) &&
        (!year || String(paper.year) === year) &&
        (!query || searchablePaperText(paper).includes(query))
    );
  }, [papers, board, year, search]);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(results.length / pageSize)));
  const visible = results.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function updatePaper(updated) {
    setRequest((current) => ({
      ...current,
      papers: current.papers.map((paper) => (paper._id === updated._id ? updated : paper)),
    }));
    setEditing((current) => (current?._id === updated._id ? updated : current));
    setViewing((current) => (current?._id === updated._id ? updated : current));
  }

  async function removePaper() {
    if (!deleting || busy) return;
    setBusy(true);
    setDeleteError('');
    try {
      await api(`${writtenPath}/${deleting._id}`, { method: 'DELETE' });
      setRequest((current) => ({
        ...current,
        papers: current.papers.filter((paper) => paper._id !== deleting._id),
      }));
      setFeedback(`${paperLabel(deleting)} প্রশ্নপত্রটি মুছে ফেলা হয়েছে।`);
      setDeleting(null);
      setEditing((current) => (current?._id === deleting._id ? null : current));
      setViewing((current) => (current?._id === deleting._id ? null : current));
      requestAnimationFrame(() => resultsRef.current?.focus());
    } catch (error) {
      setDeleteError(error.message || 'প্রশ্নপত্রটি মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section lang="bn" className="space-y-5" aria-labelledby="written-results-title">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="written-results-title" ref={resultsRef} tabIndex={-1} className="text-xl font-bold">
          লিখিত প্রশ্নপত্র (CQ)
        </h2>
        <Link href={importHref} className="btn btn-outline btn-sm">
          প্রশ্নপত্র ইমপোর্ট
        </Link>
      </header>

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
                    {directBoardLabel(value)}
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

          {visible.length ? (
            <ul className="space-y-2">
              {visible.map((paper) => (
                <li
                  key={paper._id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-base-300 bg-base-100 p-3 sm:p-4"
                >
                  <div>
                    <h3 className="font-semibold">{directBoardTitle(paper.board)}</h3>
                    <p className="text-sm text-base-content/70">
                      {yearLabel(paper.year)} ·{' '}
                      {paper.transcript ? 'প্রশ্নপত্র প্রস্তুত' : 'প্রশ্নপত্র খালি'}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="প্রশ্ন দেখুন"
                      aria-label={`${paperLabel(paper)} দেখুন`}
                      onClick={() => setViewing(paper)}
                    >
                      <Eye size={17} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="প্রশ্ন সম্পাদনা"
                      aria-label={`${paperLabel(paper)} সম্পাদনা`}
                      onClick={() => setEditing(paper)}
                    >
                      <Pencil size={17} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm text-error"
                      title="প্রশ্নপত্র মুছুন"
                      aria-label={`${paperLabel(paper)} মুছুন`}
                      onClick={() => {
                        setDeleteError('');
                        setDeleting(paper);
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
              {papers.length
                ? 'অনুসন্ধানের সঙ্গে মেলে এমন কোনো প্রশ্নপত্র পাওয়া যায়নি।'
                : 'কোনো লিখিত প্রশ্নপত্র পাওয়া যায়নি।'}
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
        title={viewing ? paperLabel(viewing) : ''}
        eyebrow="প্রশ্নপত্র দেখুন"
        onClose={() => setViewing(null)}
        size="max-w-5xl"
      >
        {viewing && <PaperPreview paper={viewing} />}
      </AppModal>

      <AppModal
        open={Boolean(editing)}
        title={editing ? paperLabel(editing) : ''}
        eyebrow="প্রশ্নপত্র সম্পাদনা"
        onClose={() => setEditing(null)}
        size="max-w-5xl"
      >
        {editing && (
          <PublishedPaperEditor
            key={`${editing._id}-${editing.updatedAt || ''}`}
            paper={editing}
            onChange={updatePaper}
            startEditing
          />
        )}
      </AppModal>

      <AppModal
        open={Boolean(deleting)}
        title="সম্পূর্ণ প্রশ্নপত্র মুছবেন?"
        eyebrow="মুছে ফেলার নিশ্চয়তা"
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        size="max-w-lg"
        footer={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              বাতিল
            </button>
            <button type="button" className="btn btn-error" disabled={busy} onClick={removePaper}>
              {busy ? 'মুছে ফেলা হচ্ছে…' : 'প্রশ্নপত্র মুছুন'}
            </button>
          </>
        }
      >
        {deleting && (
          <>
            <p className="leading-7">
              {paperLabel(deleting)} প্রশ্নপত্র, সব লিখিত প্রশ্ন এবং মূল পাতার ছবিগুলো মুছে যাবে।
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

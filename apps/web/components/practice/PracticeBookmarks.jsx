'use client';

import { BookmarkMinus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { RichContent } from '../RichContent';

export default function PracticeBookmarks({
  subtopicId,
  version,
  language,
  copy,
  disabled,
  remove,
}) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ subtopicId, page });
    setResult(null);
    setError(false);
    api(`/practice/bookmarks?${query}`, { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!response.data.length && page > 1) setPage(page - 1);
        else setResult(response);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [subtopicId, page, version, reload]);

  return (
    <section
      className="mb-5 rounded-box border border-base-300 bg-base-100 p-4"
      aria-labelledby="saved-questions-title"
    >
      <h2 className="font-semibold" id="saved-questions-title">
        {copy.saved}
      </h2>
      {error ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          {copy.bookmarkError}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setReload((value) => value + 1)}
          >
            {copy.retry}
          </button>
        </div>
      ) : !result ? (
        <p role="status" className="mt-2 text-sm">
          {copy.loadingBookmarks}
        </p>
      ) : !result.data.length ? (
        <p className="mt-2 text-sm">{copy.noSaved}</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-base-300">
            {result.data.map((item) => (
              <li key={item._id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0 break-words text-sm">
                  <RichContent
                    content={item.question?.[language] ? undefined : item.questionContent}
                    fallback={item.question}
                    language={language}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm shrink-0"
                  disabled={disabled}
                  onClick={() => remove(item._id)}
                >
                  <BookmarkMinus size={16} aria-hidden="true" />
                  {copy.unbookmark}
                </button>
              </li>
            ))}
          </ul>
          {(page > 1 || result.pagination.hasMore) && (
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn btn-sm"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                {copy.previous}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!result.pagination.hasMore}
                onClick={() => setPage(page + 1)}
              >
                {copy.more}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { directBoardLabel } from '../../../../components/DirectQuestionPaper';
import DirectQuestionSession from '../../../../components/DirectQuestionSession';
import ProtectedRoute from '../../../../components/ProtectedRoute';
import { api } from '../../../../lib/api';

const catalogPath = '/student/direct-questions';

function AttemptMessage({ children, loading = false, retry }) {
  return (
    <section
      className="mx-auto max-w-2xl rounded-box border border-base-300 bg-base-100 p-5 sm:p-8"
      lang="bn"
    >
      <p role={loading ? 'status' : 'alert'}>{children}</p>
      {!loading && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Link className="btn btn-outline" href={catalogPath}>
            বোর্ড প্রশ্নে ফিরুন
          </Link>
          {retry && (
            <button type="button" className="btn btn-primary" onClick={retry}>
              আবার চেষ্টা করুন
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Attempt({ year, board, mode }) {
  const router = useRouter();
  const [papers, setPapers] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ year, board });
    api(`/direct-questions/filter?${query}`, { signal: controller.signal })
      .then(({ papers: result }) => {
        if (!controller.signal.aborted) setPapers(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [year, board, retry]);

  if (failed) {
    return (
      <AttemptMessage
        retry={() => {
          setFailed(false);
          setRetry((value) => value + 1);
        }}
      >
        প্রশ্ন লোড করা যায়নি।
      </AttemptMessage>
    );
  }
  if (!papers) return <AttemptMessage loading>প্রশ্ন লোড হচ্ছে…</AttemptMessage>;
  if (!papers.some((paper) => paper.questions.length)) {
    return <AttemptMessage>এই বছর ও বোর্ডের জন্য কোনো প্রকাশিত প্রশ্ন পাওয়া যায়নি।</AttemptMessage>;
  }

  const yearLabel = Number(year).toLocaleString('bn-BD', { useGrouping: false });
  return (
    <DirectQuestionSession
      papers={papers}
      mode={mode}
      title={`${directBoardLabel(board)} বোর্ড ${yearLabel}`}
      onExit={() => router.replace(catalogPath)}
    />
  );
}

function AttemptRoute() {
  const params = useSearchParams();
  const year = params.get('year');
  const board = params.get('board');
  const mode = params.get('mode');

  if (
    !/^[1-9]\d{3}$/.test(year || '') ||
    !/^[a-z]+$/.test(board || '') ||
    !['practice', 'exam'].includes(mode)
  ) {
    return (
      <AttemptMessage>বোর্ড প্রশ্নের তালিকা থেকে একটি প্রশ্নপত্র ও মোড বেছে নিন।</AttemptMessage>
    );
  }

  return <Attempt key={`${year}-${board}-${mode}`} year={year} board={board} mode={mode} />;
}

export default function DirectQuestionAttemptPage() {
  return (
    <ProtectedRoute>
      <div className="px-4 py-5 sm:px-6 sm:py-8">
        <Suspense fallback={<AttemptMessage loading>প্রশ্ন লোড হচ্ছে…</AttemptMessage>}>
          <AttemptRoute />
        </Suspense>
      </div>
    </ProtectedRoute>
  );
}

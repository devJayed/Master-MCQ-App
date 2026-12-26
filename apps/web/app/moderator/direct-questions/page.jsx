'use client';

import WrittenBoardManagement from '../../../components/WrittenBoardManagement';
import DirectMcqManagement from '../../../components/DirectMcqManagement';
import { useState } from 'react';

export default function ModeratorDirectQuestionsPage() {
  const [type, setType] = useState('mcq');
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-5 md:p-10">
      <h1 className="font-display text-3xl font-bold">ডিরেক্ট বোর্ড প্রশ্ন</h1>
      <div className="join" role="group" aria-label="প্রশ্নের ধরন">
        <button
          type="button"
          className={`btn join-item ${type === 'mcq' ? 'btn-primary' : 'btn-outline'}`}
          aria-pressed={type === 'mcq'}
          onClick={() => setType('mcq')}
        >
          MCQ
        </button>
        <button
          type="button"
          className={`btn join-item ${type === 'cq' ? 'btn-primary' : 'btn-outline'}`}
          aria-pressed={type === 'cq'}
          onClick={() => setType('cq')}
        >
          CQ
        </button>
      </div>
      {type === 'mcq' ? (
        <DirectMcqManagement />
      ) : (
        <WrittenBoardManagement importHref="/moderator/direct-questions/import" />
      )}
    </main>
  );
}

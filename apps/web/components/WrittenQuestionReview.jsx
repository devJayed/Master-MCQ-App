'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { nextWrittenCqLabel, parseWrittenCqs, updateWrittenCq } from '../lib/writtenCqEditor';
import { directBoardLabel } from './DirectQuestionPaper';
import WrittenCqDialog from './WrittenCqDialog';
import { RichWrittenPaper, TranscribedQuestionPaper } from './WrittenQuestionPaper';

export const writtenPath = '/direct-questions/written';
export const transcriptTooLarge = (text) =>
  new TextEncoder().encode(text.trim()).length > 64 * 1024;
export const transcriptSizeMessage = 'প্রশ্নপত্রের লেখা ৬৪ কেবির মধ্যে রাখুন।';

export function PagePhoto({ url, index }) {
  const label = `পৃষ্ঠা ${(index + 1).toLocaleString('bn-BD')}`;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={`${label} নতুন ট্যাবে দেখুন`}
      className="block rounded-box border border-base-300 bg-base-200"
    >
      {/* The original page may be a browser-local object URL. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={`প্রশ্নপত্রের ${label}`}
        className="h-36 w-full rounded-box object-contain"
      />
    </a>
  );
}

function OriginalPages({ pages }) {
  if (!pages?.length) return null;
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="মূল প্রশ্নপত্রের ছবি">
      {pages.map(({ url }, index) => (
        <li key={url}>
          <PagePhoto url={url} index={index} />
        </li>
      ))}
    </ol>
  );
}

export function TranscriptEditor({ transcript, setTranscript, disabled, rich }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium">
        {rich ? 'প্রশ্নপত্রের HTML' : 'প্রশ্নপত্রের লেখা'}
      </span>
      <textarea
        className="textarea h-64 w-full"
        value={transcript}
        onChange={(event) => setTranscript(event.target.value)}
        required
        disabled={disabled}
        spellCheck={false}
      />
      {!rich && (
        <span className="mt-1 block text-sm text-base-content/70">
          প্রতিটি প্রশ্ন নতুন লাইনে নম্বর দিয়ে শুরু করুন। বাংলা নম্বরের জন্য &quot;১।&quot; ও ইংরেজি
          নম্বরের জন্য &quot;1.&quot; ব্যবহার করতে পারেন। উদ্দীপক ও ক–ঘ অংশ সংশ্লিষ্ট নম্বরের নিচে
          রাখুন।
        </span>
      )}
    </label>
  );
}

export function PublishedPaperEditor({ paper, manage = false, onChange, startEditing = false }) {
  const [editing, setEditing] = useState(startEditing);
  const [transcript, setTranscript] = useState(paper.transcript ?? '');
  const [draft, setDraft] = useState(paper.transcript ?? '');
  const [format, setFormat] = useState(paper.format);
  const [question, setQuestion] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [reviewed, setReviewed] = useState(false);
  const pending = useRef(false);
  const rich = format === 'html';
  const questions = editing ? parseWrittenCqs(transcript, format) : [];
  const nextLabel = manage && editing ? nextWrittenCqLabel(questions) : null;
  const hasUnsavedDraft = draft !== transcript;
  const expectedTranscript = transcript || null;

  function acceptPaper(updated) {
    setTranscript(updated.transcript ?? '');
    setDraft(updated.transcript ?? '');
    setFormat(updated.format);
    onChange?.(updated);
  }

  async function changeQuestion(target, parts) {
    const updated = updateWrittenCq(transcript, format, target, parts);
    if (transcriptTooLarge(updated)) throw new Error(transcriptSizeMessage);
    const result = await api(`${writtenPath}/${paper._id}/transcript`, {
      method: 'PATCH',
      body: JSON.stringify({
        transcript: updated,
        expectedTranscript,
        ...(parts === null ? { hideSource: true } : {}),
        format: 'html',
        reviewed: true,
      }),
    });
    acceptPaper(result.paper);
  }

  async function saveQuestion(parts) {
    await changeQuestion(question, parts);
    setQuestion(null);
    setFeedback({
      message:
        question.index === null ? 'নতুন প্রশ্ন যোগ করা হয়েছে।' : 'প্রশ্নটি সংরক্ষণ করা হয়েছে।',
    });
  }

  async function removeQuestion(item) {
    if (
      pending.current ||
      !item.canDelete ||
      !window.confirm(
        `প্রশ্ন ${item.label} মুছে ফেলবেন? মূল স্ক্যান শিক্ষার্থীদের জন্য লুকানো হবে।`
      )
    )
      return;
    pending.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      await changeQuestion(item, null);
      setFeedback({ message: 'প্রশ্নটি মুছে ফেলা হয়েছে।' });
    } catch (error) {
      setFeedback({ error: true, message: error.message || 'প্রশ্নটি মুছে ফেলা যায়নি।' });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (pending.current || !draft.trim() || (rich && !reviewed)) return;
    if (transcriptTooLarge(draft)) {
      setFeedback({ error: true, message: transcriptSizeMessage });
      return;
    }
    pending.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await api(`${writtenPath}/${paper._id}/transcript`, {
        method: 'PATCH',
        body: JSON.stringify({
          transcript: draft.trim(),
          expectedTranscript,
          ...(rich ? { format: 'html', reviewed } : {}),
        }),
      });
      acceptPaper(result.paper);
      setFeedback({ message: 'লিখিত প্রশ্নের লেখা সংরক্ষণ হয়েছে।' });
    } catch (error) {
      setFeedback({ error: true, message: error.message || 'লেখা সংরক্ষণ করা যায়নি।' });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <details
      className="rounded-box border border-base-300 p-3"
      open={editing}
      onToggle={(event) => {
        setEditing(event.currentTarget.open);
      }}
    >
      <summary className="cursor-pointer font-medium">
        {directBoardLabel(paper.board)} ·{' '}
        {paper.year.toLocaleString('bn-BD', { useGrouping: false })}
      </summary>
      {nextLabel && (
        <button
          type="button"
          className="btn btn-primary btn-sm mt-3"
          disabled={busy || hasUnsavedDraft}
          onClick={() => {
            setFeedback(null);
            setQuestion({ index: null, label: nextLabel, parts: ['', '', '', '', ''] });
          }}
        >
          নতুন সৃজনশীল প্রশ্ন যোগ করুন
        </button>
      )}
      {manage && editing && questions.length > 0 && (
        <details className="my-3 rounded-box border border-base-300 p-3">
          <summary className="cursor-pointer font-medium">সম্পূর্ণ প্রশ্নপত্র দেখুন</summary>
          <div className="mt-3 space-y-3">
            {rich ? (
              <RichWrittenPaper transcript={transcript} />
            ) : (
              <TranscribedQuestionPaper transcript={transcript} />
            )}
            <OriginalPages pages={paper.pages} />
          </div>
        </details>
      )}
      {editing && questions.length > 0 && (
        <div className="mt-3 space-y-3">
          <ul className="space-y-2">
            {questions.map((item) => (
              <li
                key={item.index}
                className="flex flex-wrap items-center justify-between gap-2 rounded-box border border-base-300 p-3"
              >
                <div className="min-w-0 break-words">
                  <p className="font-medium">প্রশ্ন {item.label}</p>
                  {item.excerpt && <p className="text-sm text-base-content/70">{item.excerpt}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={busy}
                    aria-label={`প্রশ্ন ${item.label} সম্পাদনা`}
                    onClick={() => {
                      setFeedback(null);
                      setQuestion(item);
                    }}
                  >
                    সম্পাদনা
                  </button>
                  {manage && (
                    <button
                      type="button"
                      className="btn btn-outline btn-error btn-sm"
                      disabled={busy || !item.canDelete}
                      aria-label={`প্রশ্ন ${item.label} মুছুন`}
                      onClick={() => removeQuestion(item)}
                    >
                      মুছুন
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {editing && questions.length === 0 && (
        <form className="mt-3 space-y-3" onSubmit={save}>
          <OriginalPages pages={paper.pages} />
          <TranscriptEditor
            transcript={draft}
            setTranscript={(value) => {
              setDraft(value);
              setFeedback(null);
              setReviewed(false);
            }}
            disabled={busy}
            rich={rich}
          />
          {rich && (
            <>
              <RichWrittenPaper transcript={draft} />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={reviewed}
                  disabled={busy}
                  onChange={(event) => setReviewed(event.target.checked)}
                />
                মূল ছবির সঙ্গে প্রশ্নপত্রটি মিলিয়ে দেখেছি।
              </label>
            </>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={busy || !draft.trim() || (rich && !reviewed)}
          >
            {busy ? 'সংরক্ষণ হচ্ছে…' : 'প্রশ্নের লেখা সংরক্ষণ করুন'}
          </button>
        </form>
      )}
      {manage && editing && questions.some((item) => !item.canDelete) && (
        <p className="mt-3 text-sm">
          প্রশ্নের নম্বর বা অংশের সীমানা অস্পষ্ট। ভুল প্রশ্ন মুছে যাওয়া ঠেকাতে এই সেটে পৃথক প্রশ্ন
          মোছা বন্ধ আছে।
        </p>
      )}
      {editing && feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={`alert mt-3 ${feedback.error ? 'alert-error' : 'alert-success'}`}
        >
          {feedback.message}
        </p>
      )}
      {question && (
        <WrittenCqDialog
          question={question}
          onClose={() => setQuestion(null)}
          onSave={saveQuestion}
        />
      )}
    </details>
  );
}

export function PublishedPapers({ revision }) {
  const [opened, setOpened] = useState(false);
  const [list, setList] = useState({ papers: null, error: '' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    api(`${writtenPath}/manage`, { signal: controller.signal })
      .then(({ papers }) => {
        if (!controller.signal.aborted) setList({ papers, error: '' });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setList((current) => ({
            ...current,
            error: error.message || 'প্রকাশিত প্রশ্নপত্রের তালিকা আনা যায়নি।',
          }));
        }
      });
    return () => controller.abort();
  }, [opened, revision, retry]);

  return (
    <details
      className="mt-6 space-y-3 rounded-box border border-base-300 bg-base-100 p-4 md:p-6"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary className="cursor-pointer text-lg font-bold">
        আগে প্রকাশিত প্রশ্নপত্রের লেখা যোগ বা সম্পাদনা
      </summary>
      {list.error && (
        <div className="alert alert-error">
          <p role="alert">{list.error}</p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setList((current) => ({ ...current, error: '' }));
              setRetry((current) => current + 1);
            }}
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      )}
      {opened && !list.papers && !list.error && <p role="status">প্রশ্নপত্রের তালিকা আনা হচ্ছে…</p>}
      {list.papers?.length === 0 && <p>সম্পাদনার জন্য কোনো প্রশ্নপত্র পাওয়া যায়নি।</p>}
      {list.papers?.map((paper) => (
        <PublishedPaperEditor key={paper._id} paper={paper} />
      ))}
    </details>
  );
}

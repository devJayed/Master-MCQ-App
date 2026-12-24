'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { renderPdfPages } from '../lib/writtenQuestionSources';
import { directBoardLabel } from './DirectQuestionPaper';
import { RichWrittenPaper } from './WrittenQuestionPaper';
import {
  PagePhoto,
  PublishedPapers,
  TranscriptEditor,
  transcriptSizeMessage,
  transcriptTooLarge,
  writtenPath,
} from './WrittenQuestionReview';

const boards = [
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
  'madrasah',
];
const maxImages = 8;
const maxBytes = 4 * 1024 * 1024;
const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const pdfType = 'application/pdf';
const banglaDigits = '০১২৩৪৫৬৭৮৯';
const formatPage = (index) => (index + 1).toLocaleString('bn-BD');

function ImagePreview({ file, index, pdfSource, pdfPage }) {
  const [url, setUrl] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  useEffect(() => {
    if (!pdfSource) return;
    const objectUrl = URL.createObjectURL(pdfSource);
    setPdfUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [pdfSource]);

  return (
    <>
      {url && <PagePhoto url={url} index={index} />}
      {pdfUrl && (
        <a
          href={`${pdfUrl}#page=${pdfPage}`}
          target="_blank"
          rel="noreferrer"
          className="link text-sm"
        >
          মূল PDF · পৃষ্ঠা {formatPage(pdfPage - 1)}
        </a>
      )}
    </>
  );
}

export default function WrittenQuestionImport() {
  const [board, setBoard] = useState('');
  const [year, setYear] = useState('');
  const [pages, setPages] = useState([]);
  const [error, setError] = useState('');
  const [published, setPublished] = useState('');
  const [operation, setOperation] = useState('');
  const [transcript, setTranscript] = useState('');
  const [rich, setRich] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [revision, setRevision] = useState(0);
  const nextPageId = useRef(0);
  const pending = useRef(false);
  const analysisRequest = useRef(null);
  const busy = Boolean(operation);
  const needsReview = Boolean(transcript.trim()) && !reviewed;
  const normalizedYear = year.trim().replace(/[০-৯]/g, (digit) => banglaDigits.indexOf(digit));

  useEffect(() => () => analysisRequest.current?.abort(), []);

  function clearFeedback() {
    setError('');
    setPublished('');
  }

  function updatePages(update) {
    setPages(update);
    setReviewed(false);
    clearFeedback();
  }

  async function addSources(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (pending.current || !files.length) return;
    clearFeedback();

    const pdfs = files.filter(({ type }) => type === pdfType);
    if (pdfs.length) {
      if (files.length !== 1 || !pdfs[0].size) {
        setError('একবারে একটি খালি নয় এমন PDF বেছে নিন।');
        return;
      }
      pending.current = true;
      setOperation('pdf');
      try {
        const usedBytes = pages.reduce((total, page) => total + page.file.size, 0);
        const renderedPages = await renderPdfPages(
          pdfs[0],
          maxImages - pages.length,
          maxBytes - usedBytes
        );
        appendPages(renderedPages);
      } catch (pdfError) {
        setError(
          /[\u0980-\u09FF]/u.test(pdfError.message)
            ? pdfError.message
            : 'PDF-এর পৃষ্ঠা তৈরি করা যায়নি। ফাইলটি যাচাই করে আবার চেষ্টা করুন।'
        );
      } finally {
        pending.current = false;
        setOperation('');
      }
      return;
    }

    if (files.some((file) => !acceptedTypes.includes(file.type) || file.size === 0)) {
      setError('খালি নয় এমন JPG, PNG, WebP বা PDF বেছে নিন।');
      return;
    }
    if (pages.length + files.length > maxImages) {
      setError('একটি প্রশ্নপত্রে সর্বোচ্চ ৮টি ছবি যোগ করা যাবে।');
      return;
    }
    const totalBytes =
      pages.reduce((total, page) => total + page.file.size, 0) +
      files.reduce((total, file) => total + file.size, 0);
    if (totalBytes > maxBytes) {
      setError('সব ছবি মিলিয়ে ৪ এমবির মধ্যে রাখুন।');
      return;
    }

    appendPages(files.map((file) => ({ file })));
  }

  function appendPages(sourcePages) {
    const newPages = sourcePages.map((page) => ({ ...page, id: nextPageId.current++ }));
    updatePages((current) => [...current, ...newPages]);
  }

  function movePage(index, offset) {
    updatePages((current) => {
      const next = [...current];
      const [page] = next.splice(index, 1);
      next.splice(index + offset, 0, page);
      return next;
    });
  }

  async function analyze() {
    if (pending.current || !pages.length) return;
    const controller = new AbortController();
    analysisRequest.current = controller;
    pending.current = true;
    setOperation('analyze');
    clearFeedback();
    try {
      const body = new FormData();
      pages.forEach(({ file }) => body.append('images', file));
      const result = await api(`${writtenPath}/analyze`, {
        method: 'POST',
        body,
        signal: controller.signal,
      });
      if (typeof result?.transcript !== 'string' || !result.transcript.trim()) {
        throw new Error('বিশ্লেষণ থেকে সম্পাদনাযোগ্য লেখা পাওয়া যায়নি।');
      }
      setTranscript(result.transcript);
      setRich(true);
      setReviewed(false);
    } catch (requestError) {
      if (!controller.signal.aborted) {
        setError(requestError.message || 'প্রশ্নপত্র বিশ্লেষণ করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      analysisRequest.current = null;
      pending.current = false;
      setOperation('');
    }
  }

  async function publish(event) {
    event.preventDefault();
    if (pending.current || needsReview) return;
    clearFeedback();
    if (!board || !/^[1-9]\d{3}$/.test(normalizedYear) || !pages.length) {
      setError('বোর্ড বেছে নিন, চার অঙ্কের বছর লিখুন ও অন্তত একটি ছবি যোগ করুন।');
      return;
    }
    if (!transcript.trim() || transcriptTooLarge(transcript)) {
      setError(
        transcript.trim() ? transcriptSizeMessage : 'প্রকাশের আগে প্রশ্নপত্রের লেখা যোগ করুন।'
      );
      return;
    }

    pending.current = true;
    setOperation('publish');
    try {
      const body = new FormData();
      body.append('board', board);
      body.append('year', normalizedYear);
      body.append('transcript', transcript);
      if (rich) {
        body.append('format', 'html');
        body.append('reviewed', 'true');
      }
      pages.forEach(({ file }) => body.append('images', file));
      await api(`${writtenPath}/import`, { method: 'POST', body });
      setPublished(
        `${directBoardLabel(board)} · ${Number(normalizedYear).toLocaleString('bn-BD')} প্রশ্নপত্র প্রকাশিত হয়েছে। শিক্ষার্থীরা লিখিত প্রশ্নের তালিকা থেকে এটি দেখতে পাবে।`
      );
      setBoard('');
      setYear('');
      setPages([]);
      setTranscript('');
      setRich(false);
      setReviewed(false);
      setRevision((current) => current + 1);
    } catch (requestError) {
      if (requestError.status === 409) {
        setError('এই বোর্ড ও বছরের লিখিত প্রশ্নপত্র আগেই প্রকাশিত হয়েছে।');
      } else if (requestError.status === 413) {
        setError('ছবিগুলোর মোট আকার বেশি। সব ছবি মিলিয়ে ৪ এমবির মধ্যে রাখুন।');
      } else if (requestError.status === 401 || requestError.status === 403) {
        setError('প্রকাশ করতে শিক্ষক বা মডারেটর অ্যাকাউন্টে লগইন করুন।');
      } else {
        setError(requestError.message || 'প্রশ্নপত্র প্রকাশ করা যায়নি। আবার চেষ্টা করুন।');
      }
    } finally {
      pending.current = false;
      setOperation('');
    }
  }

  return (
    <>
      <form
        className="mt-6 space-y-4 rounded-box border border-base-300 bg-base-100 p-4 md:p-6"
        onSubmit={publish}
      >
        <h2 className="text-xl font-bold">লিখিত প্রশ্নপত্র প্রকাশ</h2>
        <p className="text-sm text-base-content/70">
          বোর্ড ও বছর দিয়ে প্রশ্নপত্রের ছবি বা PDF যোগ করুন। প্রকাশের আগে মূল পৃষ্ঠার সঙ্গে সম্পাদিত
          খসড়া মিলিয়ে দেখুন।
        </p>
        <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <legend className="sr-only">প্রশ্নপত্রের তথ্য</legend>
          <label className="block">
            <span className="mb-1 block font-medium">বোর্ড</span>
            <select
              className="select w-full"
              required
              value={board}
              onChange={(event) => {
                setBoard(event.target.value);
                clearFeedback();
              }}
            >
              <option value="">বোর্ড বেছে নিন</option>
              {boards.map((value) => (
                <option key={value} value={value}>
                  {directBoardLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">পরীক্ষার বছর</span>
            <input
              className="input w-full"
              inputMode="numeric"
              maxLength={4}
              placeholder="২০২৬"
              required
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
                clearFeedback();
              }}
            />
          </label>
        </fieldset>
        <label className="block">
          <span className="mb-1 block font-medium">প্রশ্নপত্রের ছবি বা PDF যোগ করুন</span>
          <input
            type="file"
            multiple
            accept={[...acceptedTypes, pdfType].join(',')}
            disabled={busy || pages.length >= maxImages}
            className="file-input w-full max-w-lg"
            onChange={addSources}
            aria-describedby="written-image-limit"
          />
          <span id="written-image-limit" className="mt-1 block text-sm text-base-content/70">
            JPG, PNG, WebP বা PDF। সর্বোচ্চ ৮টি পৃষ্ঠা, পৃষ্ঠার ছবি মিলিয়ে ৪ এমবি। মূল PDF ২০ এমবির
            মধ্যে রাখুন।
          </span>
        </label>
        {operation === 'pdf' && <p role="status">PDF-এর পৃষ্ঠাগুলো তৈরি হচ্ছে…</p>}
        {pages.length > 0 && (
          <div className={rich ? 'grid min-w-0 gap-4 xl:grid-cols-2' : 'space-y-4'}>
            <div className="min-w-0 space-y-3">
              <h3 className="font-semibold">মূল পৃষ্ঠা</h3>
              <ol
                className={
                  rich ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3'
                }
                aria-label="পৃষ্ঠার প্রিভিউ ও ক্রম"
              >
                {pages.map(({ file, id, pdfSource, pdfPage }, index) => (
                  <li key={id} className="min-w-0 space-y-2 rounded-box border border-base-300 p-3">
                    <p className="break-all text-sm">
                      <strong>পৃষ্ঠা {formatPage(index)}</strong> · {file.name}
                    </p>
                    <ImagePreview
                      file={file}
                      index={index}
                      pdfSource={pdfSource}
                      pdfPage={pdfPage}
                    />
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        className="btn btn-xs"
                        aria-label={`পৃষ্ঠা ${formatPage(index)} আগে আনুন`}
                        disabled={busy || index === 0}
                        onClick={() => movePage(index, -1)}
                      >
                        আগে আনুন
                      </button>
                      <button
                        type="button"
                        className="btn btn-xs"
                        aria-label={`পৃষ্ঠা ${formatPage(index)} পরে নিন`}
                        disabled={busy || index === pages.length - 1}
                        onClick={() => movePage(index, 1)}
                      >
                        পরে নিন
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs text-error"
                        aria-label={`পৃষ্ঠা ${formatPage(index)} বাদ দিন`}
                        disabled={busy}
                        onClick={() => {
                          updatePages((current) => current.filter((page) => page.id !== id));
                        }}
                      >
                        বাদ দিন
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="text-sm text-base-content/70" id="written-analysis-service">
                বিশ্লেষণের জন্য পৃষ্ঠার ছবিগুলো Gemini বা OpenAI-তে পাঠানো হবে, সার্ভারে যেটি
                নির্বাচন করা আছে।
              </p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={analyze}
                disabled={busy}
                aria-describedby="written-analysis-service"
              >
                {transcript.trim()
                  ? 'বিশ্লেষণ করে খসড়া প্রতিস্থাপন করুন'
                  : 'প্রশ্নপত্র বিশ্লেষণ করুন'}
              </button>
              {operation === 'analyze' && <p role="status">প্রশ্নপত্র বিশ্লেষণ করা হচ্ছে…</p>}
            </div>
            <div className="min-w-0 space-y-3">
              <TranscriptEditor
                transcript={transcript}
                rich={rich}
                setTranscript={(value) => {
                  setTranscript(value);
                  setReviewed(false);
                  clearFeedback();
                }}
                disabled={busy}
              />
              {rich && transcript.trim() && (
                <section aria-label="প্রকাশের প্রিভিউ">
                  <h3 className="mb-2 font-semibold">প্রকাশের প্রিভিউ</h3>
                  <RichWrittenPaper transcript={transcript} preview />
                </section>
              )}
            </div>
          </div>
        )}
        {transcript.trim() && pages.length > 0 && (
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="checkbox checkbox-sm mt-0.5"
              checked={reviewed}
              disabled={busy}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            <span>মূল পৃষ্ঠার সঙ্গে লেখা, নম্বর, টেবিল, চিত্র ও সমীকরণ মিলিয়ে দেখেছি।</span>
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || needsReview || !pages.length || !transcript.trim()}
          >
            প্রশ্নপত্র প্রকাশ করুন
          </button>
          {operation === 'publish' && <p role="status">প্রশ্নপত্র প্রকাশ করা হচ্ছে…</p>}
        </div>
        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}
        {published && (
          <p className="alert alert-success" role="status">
            {published}
          </p>
        )}
      </form>
      <PublishedPapers revision={revision} />
    </>
  );
}

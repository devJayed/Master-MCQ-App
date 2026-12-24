'use client';

import { useRef, useState } from 'react';
import { API_URL, api } from '../lib/api';
import { readImportResponse } from '../lib/import-response.mjs';
import { uploadImportImages } from '../lib/question-images.mjs';
import { directBoardTitle } from './DirectQuestionPaper';
import { RichWrittenPaper } from './WrittenQuestionPaper';

const importPath = '/direct-questions/written/import';
const maxWorkbookBytes = 4 * 1024 * 1024;
const bn = (value) => value.toLocaleString('bn-BD', { useGrouping: false });
const progressLabels = {
  template: 'Excel টেমপ্লেট ডাউনলোড হচ্ছে…',
  preview: 'Excel ফাইল ও চিত্র যাচাই করা হচ্ছে…',
  publish: 'সৃজনশীল প্রশ্নপত্র প্রকাশ করা হচ্ছে…',
};

async function requestImport(mode, workbook, imageMap) {
  const body = new FormData();
  body.append('file', workbook);
  body.append('mode', mode);
  if (Object.keys(imageMap).length) body.append('imageMap', JSON.stringify(imageMap));
  const response = await fetch(`${API_URL}${importPath}/excel`, {
    method: 'POST',
    body,
    credentials: 'include',
  });

  const problem = response.ok
    ? null
    : await response
        .clone()
        .json()
        .catch(() => null);
  let result;
  try {
    result = await readImportResponse(response, { requireData: false });
  } catch (error) {
    throw Object.assign(error, { status: response.status, rows: problem?.errors });
  }
  if (result?.errors?.length) {
    throw Object.assign(new Error(result.message || 'Excel ফাইলে ত্রুটি পাওয়া গেছে।'), {
      rows: result.errors,
    });
  }
  if (
    result?.paper?.format !== 'html' ||
    typeof result.paper.transcript !== 'string' ||
    typeof result.paper.board !== 'string' ||
    !Number.isInteger(result.paper.year) ||
    !Number.isInteger(result.questionCount) ||
    result.questionCount < 1
  ) {
    throw new Error('সার্ভার থেকে প্রশ্নপত্রের তথ্য পাওয়া যায়নি।');
  }
  return result;
}

function issueText(issue) {
  if (typeof issue === 'string') return issue;
  if (typeof issue?.message !== 'string') return null;
  return Number.isInteger(issue.row) ? `সারি ${bn(issue.row)}: ${issue.message}` : issue.message;
}

function workbookError(error, fallback) {
  return {
    message:
      error.status === 409
        ? 'এই বোর্ড ও বছরের লিখিত প্রশ্নপত্র আগেই প্রকাশিত হয়েছে।'
        : error.message || fallback,
    rows: Array.isArray(error.rows) ? error.rows.map(issueText).filter(Boolean) : [],
  };
}

export default function WrittenCqExcelImport() {
  const [workbook, setWorkbook] = useState(null);
  const [images, setImages] = useState([]);
  const [preview, setPreview] = useState(null);
  const [operation, setOperation] = useState('');
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState('');
  const pending = useRef(false);
  const imageCache = useRef(new WeakMap());
  const formRef = useRef(null);
  const busy = Boolean(operation);

  function resetPreview() {
    setPreview(null);
    setError(null);
    setSuccess('');
  }

  async function run(mode, action, fallback) {
    if (pending.current) return;
    pending.current = true;
    setOperation(mode);
    setError(null);
    setSuccess('');
    try {
      await action();
    } catch (requestError) {
      setError(workbookError(requestError, fallback));
    } finally {
      pending.current = false;
      setOperation('');
    }
  }

  function downloadTemplate() {
    return run(
      'template',
      async () => {
        const response = await fetch(`${API_URL}${importPath}/template`, {
          credentials: 'include',
        });
        if (!response.ok) await readImportResponse(response, { requireData: false });
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = 'written-board-questions.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      'Excel টেমপ্লেট ডাউনলোড করা যায়নি।'
    );
  }

  function validate(event) {
    event.preventDefault();
    if (pending.current || !workbook) return;
    setPreview(null);
    return run(
      'preview',
      async () => {
        if (!/\.xlsx$/i.test(workbook.name) || !workbook.size) {
          throw new Error('খালি নয় এমন Excel (.xlsx) ফাইল বেছে নিন।');
        }
        if (workbook.size > maxWorkbookBytes) {
          throw new Error('Excel ফাইলটি ৪ এমবির মধ্যে রাখুন।');
        }
        const imageMap = await uploadImportImages(
          images,
          async (image) => {
            const body = new FormData();
            body.append('image', image);
            const result = await api('/questions/images', { method: 'POST', body });
            return result.data.url;
          },
          imageCache.current
        );
        const result = await requestImport('preview', workbook, imageMap);
        setPreview({ ...result, workbook, imageMap });
      },
      'Excel ফাইল যাচাই করা যায়নি।'
    );
  }

  function publish() {
    if (pending.current || !preview || preview.workbook !== workbook) return;
    return run(
      'publish',
      async () => {
        await requestImport('publish', preview.workbook, preview.imageMap);
        setSuccess('সৃজনশীল প্রশ্নপত্র প্রকাশিত হয়েছে। শিক্ষার্থীরা এখন এটি দেখতে পাবে।');
        setPreview(null);
        setWorkbook(null);
        setImages([]);
        imageCache.current = new WeakMap();
        formRef.current?.reset();
      },
      'সৃজনশীল প্রশ্নপত্র প্রকাশ করা যায়নি।'
    );
  }

  return (
    <div className="mt-6 space-y-4">
      <form
        ref={formRef}
        className="space-y-4 rounded-box border border-base-300 bg-base-100 p-4 md:p-6"
        onSubmit={validate}
      >
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={busy}
          onClick={downloadTemplate}
        >
          সৃজনশীল প্রশ্নের Excel টেমপ্লেট ডাউনলোড
        </button>
        <p className="text-sm text-base-content/70">
          Paper শিটে বোর্ড ও বছর দিন। CQ শিটে প্রতি সারিতে একটি প্রশ্নের নম্বর, উদ্দীপক, ক–ঘ অংশ এবং
          প্রতিটি অংশের বরাদ্দ নম্বর লিখুন।
        </p>
        <label className="block">
          <span className="mb-1 block font-medium">
            প্রশ্নপত্রের Excel ফাইল (.xlsx, সর্বোচ্চ ৪ এমবি)
          </span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
            disabled={busy}
            className="file-input w-full max-w-md"
            onChange={(event) => {
              setWorkbook(event.target.files[0] || null);
              resetPreview();
            }}
          />
        </label>
        <label className="block">
          <span className="mb-1 block font-medium">চিত্র সংযুক্তি (ঐচ্ছিক)</span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            className="file-input w-full max-w-md"
            aria-describedby="written-excel-attachment-help"
            onChange={(event) => {
              setImages(Array.from(event.target.files));
              resetPreview();
            }}
          />
          <span
            id="written-excel-attachment-help"
            className="mt-1 block text-sm text-base-content/70"
          >
            উদ্দীপক ও ক, খ, গ, ঘ-এর টেবিল, চিত্র বা সমীকরণের HTML সংশ্লিষ্ট{' '}
            <code>Rich Content</code> কলামে দিন। আগের টেমপ্লেটে সেলের শুরুতে <code>html:</code>{' '}
            ব্যবহার করা যাবে। সংযুক্ত চিত্রের হুবহু ফাইলনাম <code>img</code> ট্যাগের{' '}
            <code>src</code> হিসেবে দিন। পাশাপাশি টেবিল বা চিত্র রাখতে একই{' '}
            <code>&lt;div data-cq-layout="row"&gt;</code> ব্লকে রাখুন। কোড দেখাতে{' '}
            <code>{'\x60\x60\x60c'}</code>, <code>{'\x60\x60\x60python'}</code>,{' '}
            <code>{'\x60\x60\x60html'}</code> বা <code>{'\x60\x60\x60sql'}</code> দিয়ে শুরু করে{' '}
            <code>{'\x60\x60\x60'}</code> দিয়ে শেষ করুন।
          </span>
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !workbook}>
          যাচাই ও প্রিভিউ
        </button>
      </form>
      {operation && <p role="status">{progressLabels[operation]}</p>}
      {error && (
        <div className="alert alert-error block" role="alert">
          <p>{error.message}</p>
          {error.rows.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 ps-5">
              {error.rows.map((row, index) => (
                <li key={index}>{row}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {success && (
        <p className="alert alert-success" role="status">
          {success}
        </p>
      )}
      {preview && (
        <section className="space-y-4" aria-labelledby="written-excel-preview-title">
          <h2 id="written-excel-preview-title" className="text-xl font-bold">
            প্রশ্নপত্রের প্রিভিউ
          </h2>
          <p className="text-sm text-base-content/70">
            {directBoardTitle(preview.paper.board)} · {bn(preview.paper.year)} ·{' '}
            {bn(preview.questionCount)}টি সৃজনশীল প্রশ্ন
          </p>
          <RichWrittenPaper transcript={preview.paper.transcript} />
          <button type="button" className="btn btn-primary" disabled={busy} onClick={publish}>
            প্রশ্নপত্র প্রকাশ করুন
          </button>
        </section>
      )}
    </div>
  );
}

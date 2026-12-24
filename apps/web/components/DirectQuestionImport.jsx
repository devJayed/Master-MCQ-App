'use client';

import { useRef, useState } from 'react';
import { API_URL, api } from '../lib/api';
import { readImportResponse } from '../lib/import-response.mjs';
import { uploadImportImages } from '../lib/question-images.mjs';
import { DirectQuestionPaper } from './DirectQuestionPaper';
import WrittenCqExcelImport from './WrittenCqExcelImport';
import WrittenQuestionImport from './WrittenQuestionImport';

const importPath = '/direct-questions/import';

function McqQuestionImport() {
  const [file, setFile] = useState(null);
  const [images, setImages] = useState([]);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const uploadedImages = useRef(new WeakMap());
  const formRef = useRef(null);

  function clearFeedback() {
    setPreview(null);
    setError('');
    setSuccess('');
  }

  async function runAction(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await action();
    } catch (requestError) {
      setError(requestError.message || 'প্রশ্নপত্র ইমপোর্ট করা যায়নি।');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function downloadTemplate() {
    return runAction(async () => {
      const response = await fetch(`${API_URL}${importPath}/template`, { credentials: 'include' });
      if (!response.ok) await readImportResponse(response, { requireData: false });
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'direct-board-questions.xlsx';
      link.click();
      URL.revokeObjectURL(url);
    });
  }

  function submit(isPreview) {
    if (!file || (!isPreview && !preview)) return;
    return runAction(async () => {
      if (isPreview) setPreview(null);
      if (!/\.xlsx$/i.test(file.name)) throw new Error('একটি Excel (.xlsx) ফাইল বেছে নিন।');
      const imageMap = await uploadImportImages(
        images,
        async (image) => {
          const upload = new FormData();
          upload.append('image', image);
          const result = await api('/questions/images', { method: 'POST', body: upload });
          return result.data.url;
        },
        uploadedImages.current
      );
      const body = new FormData();
      body.append('file', file);
      body.append('imageMap', JSON.stringify(imageMap));
      const result = await api(isPreview ? `${importPath}/validate` : importPath, {
        method: 'POST',
        body,
      });
      if (isPreview) {
        setPreview(result.paper);
        return;
      }

      setSuccess('প্রশ্নপত্র ইমপোর্ট হয়েছে। শিক্ষার্থীরা প্রকাশিত প্রশ্নগুলো দেখতে পাবে।');
      setPreview(null);
      setFile(null);
      setImages([]);
      uploadedImages.current = new WeakMap();
      formRef.current?.reset();
    });
  }

  return (
    <>
      <form
        ref={formRef}
        className="mt-6 space-y-4 rounded-box border border-base-300 bg-base-100 p-4 md:p-6"
        onSubmit={(event) => {
          event.preventDefault();
          submit(true);
        }}
      >
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={busy}
          onClick={downloadTemplate}
        >
          এক শিটের Excel টেমপ্লেট ডাউনলোড
        </button>
        <p className="text-sm text-base-content/70">
          একটি Questions শিটে প্রতি সারিতে একটি প্রশ্ন দিন। প্রথম প্রশ্নের Tags সেলে প্রশ্নপত্রের
          ট্যাগটি আগে দিন, যেমন DB'25 (ঢাকা বোর্ড, ২০২৫) বা All'26 (সকল বোর্ড, ২০২৬)। সঠিক অপশন
          (A–D), ব্যাখ্যা ও Status একই শিটে থাকবে।
        </p>
        <p className="text-sm text-base-content/70">
          একই উদ্দীপকের প্রশ্নগুলোতে একই Stimulus ID দিন। উদ্দীপকের লেখা বা Rich Content ওই ID-এর
          একটি সারিতেই পূরণ করুন।
        </p>
        <p className="text-sm text-base-content/70">
          অন্য বোর্ড বা বছরে আসা প্রশ্ন শনাক্ত করতে Tags কলামে কমা দিয়ে ট্যাগ দিন। Status কলামে
          published, draft বা archived লিখুন। ফাঁকা রাখলে প্রশ্ন প্রকাশিত হিসেবে ইমপোর্ট হবে।
        </p>
        <label className="block">
          <span className="mb-1 block font-medium">প্রশ্নপত্রের Excel ফাইল (.xlsx)</span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
            disabled={busy}
            className="file-input w-full max-w-md"
            onChange={(event) => {
              setFile(event.target.files[0] || null);
              clearFeedback();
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
            onChange={(event) => {
              setImages(Array.from(event.target.files));
              clearFeedback();
            }}
          />
          <span className="mt-1 block text-sm text-base-content/70">
            image ব্লকের url-এ সংযুক্ত ফাইলের হুবহু নাম অথবা HTTP(S) লিংক দিন।
          </span>
        </label>
        <button type="submit" disabled={busy || !file} className="btn btn-primary">
          যাচাই ও প্রিভিউ
        </button>
      </form>

      {busy && (
        <p className="mt-4" role="status">
          প্রশ্নপত্র প্রক্রিয়া করা হচ্ছে…
        </p>
      )}
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="alert alert-success mt-4" role="status">
          {success}
        </p>
      )}

      {preview && (
        <section className="mt-8" aria-labelledby="direct-question-preview">
          <h2 id="direct-question-preview" className="text-xl font-bold">
            প্রশ্নপত্রের প্রিভিউ
          </h2>
          <div className="my-4">
            <DirectQuestionPaper paper={preview} showAnswers showMetadata />
          </div>
          <button
            type="button"
            disabled={busy}
            className="btn btn-primary"
            onClick={() => submit(false)}
          >
            প্রশ্নপত্র ইমপোর্ট করুন
          </button>
        </section>
      )}
    </>
  );
}

export default function DirectQuestionImport() {
  const [type, setType] = useState('mcq');

  return (
    <main lang="bn" className="mx-auto max-w-5xl p-5 md:p-10">
      <h1 className="font-display text-3xl font-bold">ডিরেক্ট বোর্ড প্রশ্ন ইমপোর্ট</h1>
      <p className="mt-2 text-base-content/70">
        প্রতি বছর ও বোর্ডের জন্য একটি করে প্রশ্নপত্র ইমপোর্ট করুন।
      </p>
      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="প্রশ্নের ধরন">
        {[
          ['mcq', 'এমসিকিউ (Excel)'],
          ['written-excel', 'সৃজনশীল প্রশ্ন (Excel)'],
          ['written', 'লিখিত প্রশ্ন (ছবি)'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`btn btn-sm ${type === value ? 'btn-primary' : 'btn-outline'}`}
            aria-pressed={type === value}
            onClick={() => setType(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div hidden={type !== 'mcq'}>
        <McqQuestionImport />
      </div>
      <div hidden={type !== 'written-excel'}>
        <WrittenCqExcelImport />
      </div>
      <div hidden={type !== 'written'}>
        <WrittenQuestionImport />
      </div>
    </main>
  );
}

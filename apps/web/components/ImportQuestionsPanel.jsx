'use client';

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  RefreshCcw,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { API_URL, api } from '../lib/api';
import { uploadImportImages, validateImportImages } from '../lib/question-images.mjs';
import { readImportResponse } from '../lib/import-response.mjs';
import { useLanguage } from './LanguageProvider';

const text = (language, bn, en) => (language === 'bn' ? bn : en);
const number = (value, language) =>
  Number(value || 0).toLocaleString(language === 'bn' ? 'bn-BD' : 'en-US');

export default function ImportQuestionsPanel({ basePath = '/moderator/questions' }) {
  const { language } = useLanguage();
  const [file, setFile] = useState(null);
  const [images, setImages] = useState([]);
  const imageCache = useRef(new WeakMap());
  const imageInput = useRef(null);
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState('info');
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState(null);
  const actionPending = useRef(false);
  const fileInput = useRef(null);
  const pending = busy || importing;

  const downloadTemplate = async () => {
    if (actionPending.current) return;
    actionPending.current = true;
    setBusy(true);
    setMessage('');
    setMessageTone('info');
    try {
      const response = await fetch(`${API_URL}/questions/import/template`, {
        credentials: 'include',
      });
      if (!response.ok) await readImportResponse(response, { requireData: false });
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'question-bank-import-template.xlsx';
      anchor.click();
      URL.revokeObjectURL(url);
      setMessage(
        text(language, 'টেমপ্লেট সফলভাবে ডাউনলোড হয়েছে।', 'Template downloaded successfully.')
      );
      setMessageTone('success');
    } catch (error) {
      setMessage(
        error.message ||
          text(language, 'টেমপ্লেট ডাউনলোড করা যায়নি।', 'Could not download the template.')
      );
      setMessageTone('error');
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  };

  const validateFile = async () => {
    if (actionPending.current) return;
    if (!file) {
      setMessage(
        text(
          language,
          'যাচাই করার আগে একটি Excel বা CSV ফাইল বেছে নিন।',
          'Choose an Excel or CSV file before validating.'
        )
      );
      setMessageTone('warning');
      return;
    }

    actionPending.current = true;
    setPreview(null);
    setImportSummary(null);
    setBusy(true);
    setMessage('');
    setMessageTone('info');
    try {
      const imageMap = await uploadImportImages(
        images,
        async (image) => {
          setMessage(`Uploading image: ${image.name}`);
          const body = new FormData();
          body.append('image', image);
          const result = await api('/questions/images', { method: 'POST', body });
          return result.data.url;
        },
        imageCache.current
      );
      const form = new FormData();
      form.append('file', file);
      form.append('imageMap', JSON.stringify(imageMap));
      const response = await fetch(`${API_URL}/questions/import/validate`, {
        method: 'POST',
        body: form,
        credentials: 'include',
      });
      const payload = await readImportResponse(response);
      const result = payload.data || {};
      setPreview({
        totalRows: Number(result.totalRows || 0),
        validRows: Number(result.validRows || 0),
        invalidRows: Number(result.invalidRows || 0),
        rows: Array.isArray(result.rows) ? result.rows : [],
        errors: Array.isArray(result.errors) ? result.errors : [],
      });
      setImportSummary(null);
      setMessage(
        result.invalidRows
          ? text(
              language,
              `${number(result.validRows, language)}টি সঠিক এবং ${number(result.invalidRows, language)}টি ত্রুটিপূর্ণ সারি পাওয়া গেছে।`,
              `${number(result.validRows, language)} valid rows and ${number(result.invalidRows, language)} invalid rows were detected.`
            )
          : text(
              language,
              `${number(result.validRows, language)}টি সঠিক সারি ইমপোর্টের জন্য প্রস্তুত।`,
              `${number(result.validRows, language)} valid rows are ready for import.`
            )
      );
      setMessageTone(result.invalidRows ? 'warning' : 'success');
    } catch (error) {
      setMessage(
        error.message || text(language, 'ফাইলটি যাচাই করা যায়নি।', 'Could not validate the file.')
      );
      setMessageTone('error');
      setPreview(null);
    } finally {
      actionPending.current = false;
      setBusy(false);
    }
  };

  const importValidatedRows = async () => {
    if (actionPending.current) return;
    if (!preview || !preview.rows.length) {
      setMessage(
        text(
          language,
          'প্রশ্ন ইমপোর্টের আগে ফাইল যাচাই সফল হতে হবে।',
          'Validation must succeed before importing questions.'
        )
      );
      setMessageTone('warning');
      return;
    }
    if (preview.invalidRows > 0) {
      setMessage(
        text(
          language,
          'চূড়ান্ত ইমপোর্টের আগে ত্রুটিপূর্ণ সারিগুলো ঠিক করুন।',
          'Fix invalid rows before final import.'
        )
      );
      setMessageTone('warning');
      return;
    }

    actionPending.current = true;
    setImporting(true);
    setMessage('');
    setMessageTone('info');
    try {
      const response = await fetch(`${API_URL}/questions/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ validatedRows: preview.rows }),
        credentials: 'include',
      });
      const payload = await readImportResponse(response);
      setImportSummary({
        importedCount: payload.data?.importedCount || 0,
        message: payload.message || 'Import finished.',
      });
      setPreview(null);
      setFile(null);
      setImages([]);
      imageCache.current = new WeakMap();
      if (imageInput.current) imageInput.current.value = '';
      if (fileInput.current) fileInput.current.value = '';
      setMessage(
        text(language, 'প্রশ্নগুলো সফলভাবে ইমপোর্ট হয়েছে।', 'Questions imported successfully.')
      );
      setMessageTone('success');
    } catch (error) {
      setMessage(error.message || text(language, 'ইমপোর্ট ব্যর্থ হয়েছে।', 'Import failed.'));
      setMessageTone('error');
    } finally {
      actionPending.current = false;
      setImporting(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl p-5 md:p-10">
      <Link href={basePath} className="btn btn-ghost btn-sm mb-4 -ml-3">
        <ArrowLeft size={16} />
        {text(language, 'প্রশ্নভাণ্ডারে ফিরুন', 'Back to question bank')}
      </Link>
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold tracking-widest text-base-content/50">
            {text(language, 'প্রশ্নভাণ্ডার', 'QUESTION BANK')}
          </p>
          <h1 className="mt-2 font-display text-4xl font-bold">
            {text(language, 'প্রশ্ন ইমপোর্ট করুন', 'Import questions')}
          </h1>
          <p className="mt-2 text-sm text-base-content/60">
            {text(
              language,
              'টেমপ্লেট ডাউনলোড করুন, পূরণ করা সারিগুলো যাচাই করুন, তারপর শুধু নিশ্চিত ডেটা ইমপোর্ট করুন।',
              'Download the template, validate uploaded rows, then import only confirmed data.'
            )}
          </p>
        </div>
        <button
          onClick={downloadTemplate}
          disabled={pending}
          className="btn btn-outline btn-primary"
        >
          {busy ? <span className="loading loading-spinner loading-xs" /> : <Download size={16} />}{' '}
          {text(language, 'টেমপ্লেট ডাউনলোড করুন', 'Download template')}
        </button>
      </div>

      <section className="mt-6 rounded-box border border-base-300 bg-base-100 p-4">
        <div className="mb-4 flex gap-3 rounded-box bg-base-200 p-3 text-sm text-base-content/70">
          <Info size={18} className="mt-0.5 shrink-0 text-primary" />
          <p>
            {text(
              language,
              'ধাপ: টেমপ্লেট পূরণ করুন → ফাইল নির্বাচন করুন → যাচাই করুন → ত্রুটি না থাকলে ইমপোর্ট করুন। .xlsx, .xls ও .csv ফাইল গ্রহণযোগ্য।',
              'Steps: complete the template → select the file → validate it → import when no errors remain. .xlsx, .xls, and .csv files are accepted.'
            )}
          </p>
        </div>
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <label
            className={`btn btn-primary relative focus-within:outline focus-within:outline-2 ${pending ? 'btn-disabled' : 'cursor-pointer'}`}
          >
            <Upload size={16} /> {text(language, 'Excel / CSV নির্বাচন করুন', 'Select Excel / CSV')}
            <input
              type="file"
              ref={fileInput}
              disabled={pending}
              accept=".xlsx,.xls,.csv"
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              aria-label={text(language, 'ইমপোর্ট ফাইল নির্বাচন করুন', 'Choose import file')}
              onChange={(event) => {
                if (actionPending.current) return;
                setFile(event.target.files?.[0] || null);
                setPreview(null);
                setImportSummary(null);
                setMessage('');
              }}
            />
          </label>
          <span className="text-sm text-base-content/70">
            {file
              ? file.name
              : text(language, 'এখনো কোনো ফাইল নির্বাচন করা হয়নি', 'No file selected yet')}
          </span>
          <button onClick={validateFile} disabled={pending || !file} className="btn btn-secondary">
            {busy ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <RefreshCcw size={16} />
            )}{' '}
            {text(language, 'যাচাই করুন', 'Validate')}
          </button>
          <button
            onClick={importValidatedRows}
            disabled={pending || !preview || preview.invalidRows > 0 || !preview.rows.length}
            className="btn btn-primary"
          >
            {importing ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <FileSpreadsheet size={16} />
            )}{' '}
            {text(language, 'ইমপোর্ট করুন', 'Import')}
          </button>
        </div>

        <div className="mt-5 grid gap-2 border-t border-base-300 pt-4">
          <label htmlFor="import-images" className="text-sm font-semibold">
            {text(language, 'সাথে ছবি দিন (ঐচ্ছিক)', 'Attach images (optional)')}
          </label>
          <input
            id="import-images"
            ref={imageInput}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            disabled={pending}
            aria-describedby="import-images-help"
            className="file-input file-input-bordered w-full max-w-lg"
            onChange={(event) => {
              if (actionPending.current) return;
              setPreview(null);
              setImportSummary(null);
              const next = Array.from(event.target.files || []);
              try {
                validateImportImages(next);
                setImages(next);
                setMessage('');
              } catch (error) {
                event.target.value = '';
                setImages([]);
                setMessage(error.message);
                setMessageTone('error');
              }
            }}
          />
          <div id="import-images-help" className="grid gap-1 text-xs text-base-content/65">
            <p>
              {text(
                language,
                'সর্বোচ্চ ৩০টি JPEG, PNG বা WebP ছবি, প্রতিটি সর্বোচ্চ ৩ MB। প্রতিটি ছবির আলাদা ফাইলের নাম থাকতে হবে।',
                'Up to 30 JPEG, PNG or WebP images, 3 MB each. Filenames must be unique.'
              )}
            </p>
            <p>
              {text(
                language,
                'শিটের ইমেজ ব্লকে ছবির ফাইলের নাম দিন। উদাহরণ:',
                'Use the attachment filename as the image block URL in a rich content cell. Example:'
              )}
            </p>
            <code className="break-all">
              {'[{"type":"image","url":"diagram.png","alt":"Diagram"}]'}
            </code>
            <p>
              {text(
                language,
                'আগের HTTP/HTTPS ছবির URL ব্যবহার করা যাবে। শিটের ভেতরে বসানো ছবি বের করা হয় না; আলাদা ফাইল হিসেবে দিন।',
                'Existing HTTP/HTTPS image URLs still work. Images embedded inside spreadsheets are not extracted; attach them as separate files.'
              )}
            </p>
            {images.length > 0 && <p>{images.map((image) => image.name).join(', ')}</p>}
          </div>
        </div>

        {message && (
          <div
            role={messageTone === 'error' ? 'alert' : 'status'}
            className={`mt-4 flex items-center gap-2 rounded-box border p-3 text-sm ${messageTone === 'success' ? 'border-success/30 bg-success/10 text-success' : messageTone === 'error' ? 'border-error/30 bg-error/10 text-error' : 'border-warning/30 bg-warning/10 text-warning'}`}
          >
            {messageTone === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <span>{message}</span>
          </div>
        )}
      </section>

      {importSummary && (
        <div className="mt-6 rounded-box border border-success/30 bg-success/10 p-4 text-success">
          <b className="block">{text(language, 'ইমপোর্টের সারসংক্ষেপ', 'Import summary')}</b>
          <span>
            {text(
              language,
              `${number(importSummary.importedCount, language)}টি প্রশ্ন ইমপোর্ট হয়েছে।`,
              `${number(importSummary.importedCount, language)} questions imported.`
            )}
          </span>
        </div>
      )}

      {preview && (
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <div className="rounded-box border border-base-300 bg-base-100 p-4">
            <p className="text-xs tracking-[0.2em] text-base-content/50">
              {text(language, 'মোট সারি', 'TOTAL ROWS')}
            </p>
            <b className="mt-2 block text-3xl">{number(preview.totalRows, language)}</b>
          </div>
          <div className="rounded-box border border-success/30 bg-success/10 p-4 text-success">
            <p className="text-xs tracking-[0.2em]">{text(language, 'সঠিক সারি', 'VALID ROWS')}</p>
            <b className="mt-2 block text-3xl">{number(preview.validRows, language)}</b>
          </div>
          <div className="rounded-box border border-error/30 bg-error/10 p-4 text-error">
            <p className="text-xs tracking-[0.2em]">
              {text(language, 'ত্রুটিপূর্ণ সারি', 'INVALID ROWS')}
            </p>
            <b className="mt-2 block text-3xl">{number(preview.invalidRows, language)}</b>
          </div>
        </div>
      )}

      {preview && preview.errors.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-box border border-base-300 bg-base-100">
          <table className="table table-zebra">
            <thead>
              <tr>
                <th>{text(language, 'Excel সারি', 'Excel row')}</th>
                <th>{text(language, 'ঘর', 'Field')}</th>
                <th>{text(language, 'ত্রুটি', 'Error')}</th>
              </tr>
            </thead>
            <tbody>
              {preview.errors.map((error, index) => (
                <tr key={`${error.excelRowNumber}-${error.field}-${index}`}>
                  <td>
                    {text(
                      language,
                      `সারি ${number(error.excelRowNumber, language)}`,
                      `Row ${number(error.excelRowNumber, language)}`
                    )}
                  </td>
                  <td>{error.field || text(language, 'প্রশ্ন', 'Question')}</td>
                  <td>{error.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

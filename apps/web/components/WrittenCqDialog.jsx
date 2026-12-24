'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { validateQuestionImage } from '../lib/question-images.mjs';
import { partLabels } from '../lib/writtenCqEditor';
import { RichWrittenPaper } from './WrittenQuestionPaper';

const table =
  '<table><tbody><tr><td></td><td></td></tr><tr><td></td><td></td></tr></tbody></table>';

const mediaLabels = { img: 'ছবি', svg: 'ডায়াগ্রাম', table: 'টেবিল' };

function readMedia(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return { template, media: [...template.content.querySelectorAll('img, svg, table')] };
}

function CqPartEditor({ label, content, update, attach }) {
  const { template, media } = readMedia(content);
  return (
    <section className="min-w-0 space-y-3 rounded-box border border-base-300 p-3">
      <label className="block">
        <span className="font-medium">{label} অংশের লেখা ও HTML</span>
        <textarea
          className="textarea mt-1 min-h-40 w-full"
          value={content}
          onChange={(event) => update(event.target.value)}
          spellCheck={false}
        />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          ছবি বা SVG ডায়াগ্রাম যোগ করুন
          <input
            className="file-input file-input-sm max-w-full"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg"
            onChange={attach}
          />
        </label>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => update(`${content}\n${table}`)}
        >
          টেবিল যোগ করুন
        </button>
      </div>
      {media.length > 0 && (
        <ul className="space-y-2">
          {media.map((node, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2">
              <span>
                {mediaLabels[node.localName]} {(index + 1).toLocaleString('bn-BD')}
              </span>
              {node.localName === 'table' ? (
                <details className="w-full">
                  <summary className="cursor-pointer text-sm">টেবিলের ঘর সম্পাদনা করুন</summary>
                  {[...(node.rows ?? [])].map((row, rowIndex) => (
                    <div key={rowIndex} className="mt-2 flex flex-wrap gap-2">
                      {[...row.cells].map((cell, columnIndex) => (
                        <label key={columnIndex} className="grid gap-1 text-xs">
                          সারি {rowIndex + 1} · ঘর {columnIndex + 1}
                          <input
                            className="input input-sm max-w-full"
                            value={cell.textContent}
                            disabled={Boolean(cell.children.length)}
                            onChange={(event) => {
                              cell.textContent = event.target.value;
                              update(template.innerHTML);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  ))}
                  <p className="mt-2 text-xs">
                    ঘরের বিন্যাস বা সমৃদ্ধ কনটেন্ট বদলাতে উপরের HTML ঘরটি ব্যবহার করুন।
                  </p>
                </details>
              ) : (
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  প্রতিস্থাপন
                  <input
                    type="file"
                    className="file-input file-input-xs max-w-full"
                    accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg"
                    onChange={(event) => attach(event, index)}
                  />
                </label>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-xs text-error"
                onClick={() => {
                  node.remove();
                  update(template.innerHTML);
                }}
              >
                বাদ দিন
              </button>
            </li>
          ))}
        </ul>
      )}
      {content.trim() && <RichWrittenPaper transcript={content} />}
    </section>
  );
}

export default function WrittenCqDialog({ question, onClose, onSave }) {
  const dialog = useRef(null);
  const operation = useRef(false);
  const [parts, setParts] = useState(question.parts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  function update(slot, value) {
    setParts((current) => current.map((part, index) => (index === slot ? value : part)));
  }

  async function attach(event, slot, replaceIndex) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    const content = parts[slot];
    const { template, media } = readMedia(content);
    try {
      let node;
      if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
        if (file.size > 64 * 1024) throw new Error('SVG ফাইলটি ৬৪ কেবির মধ্যে রাখুন।');
        const svg = await file.text();
        node = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
        if (node.localName !== 'svg') throw new Error('সঠিক SVG ফাইল নির্বাচন করুন।');
      } else {
        validateQuestionImage(file);
        const body = new FormData();
        body.append('image', file);
        const result = await api('/questions/images', { method: 'POST', body });
        node = document.createElement('img');
        node.src = result.data.url;
        node.alt = file.name;
      }
      if (replaceIndex === undefined) {
        update(slot, `${content}\n<figure>${node.outerHTML}</figure>`);
      } else {
        media[replaceIndex].replaceWith(node);
        update(slot, template.innerHTML);
      }
    } catch (failure) {
      setError(failure.message || 'ছবি যোগ করা যায়নি।');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave(parts);
    } catch (failure) {
      setError(failure.message || 'প্রশ্ন সংরক্ষণ করা যায়নি।');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="written-cq-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!operation.current) onClose();
      }}
    >
      <form onSubmit={save} className="modal-box max-h-[90dvh] w-11/12 max-w-4xl space-y-4">
        <h3 id="written-cq-title" className="text-lg font-bold">
          {question.index === null
            ? `নতুন প্রশ্ন ${question.label}`
            : `প্রশ্ন ${question.label} সম্পাদনা`}
        </h3>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          <legend className="sr-only">প্রশ্নের অংশ</legend>
          {partLabels.map((label, index) => (
            <CqPartEditor
              key={label}
              label={label}
              content={parts[index]}
              update={(value) => update(index, value)}
              attach={(event, replaceIndex) => attach(event, index, replaceIndex)}
            />
          ))}
        </fieldset>
        {error && (
          <p className="alert alert-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-action">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            বাতিল
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'অপেক্ষা করুন…' : 'প্রশ্ন সংরক্ষণ করুন'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

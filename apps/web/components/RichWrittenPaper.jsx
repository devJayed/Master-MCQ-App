import katex from 'katex';
import { useEffect, useRef } from 'react';
import { sanitizeWrittenPaperHtml } from '../../api/src/services/writtenPaperHtml.service';
import styles from './RichWrittenPaper.module.css';

export default function RichWrittenPaper({ transcript }) {
  const paper = useRef(null);
  const html = sanitizeWrittenPaperHtml(transcript);

  useEffect(() => {
    for (const node of paper.current.querySelectorAll('span[data-latex]')) {
      try {
        // Keep the printed fallback if the expression needs further editing.
        const rendered = katex.renderToString(node.dataset.latex, {
          trust: false,
          maxExpand: 100,
          maxSize: 10,
        });
        node.innerHTML = rendered;
      } catch {
        // The original printed expression remains visible.
      }
    }
  }, [html]);

  return (
    <article
      ref={paper}
      className={`${styles.paper} rounded-box border border-base-300 bg-base-100 p-3 leading-relaxed sm:p-6`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

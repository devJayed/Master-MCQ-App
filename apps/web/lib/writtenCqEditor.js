const numberPattern = /^\s*(?:প্রশ্ন\s*)?([০-৯0-9]{1,2})\s*[।.\):]/u;
const partPattern = /^\s*(?:\(([কখগঘa-d])\)|([কখগঘa-d])[)।.:])/iu;
export const partLabels = ['উদ্দীপক', 'ক', 'খ', 'গ', 'ঘ'];

function templateFor(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template;
}

function escapeHtml(value) {
  const element = document.createElement('div');
  element.textContent = value;
  return element.innerHTML;
}

function markers(root, pattern) {
  const elements = [...root.querySelectorAll('section, h1, h2, h3, h4, p, li, div, pre')];
  const matches = elements.flatMap((element) => {
    if (element.closest('table, svg, figure')) return [];
    const text = element.textContent.replace(/\u00a0/g, ' ');
    const match = text.match(pattern);
    return match ? [{ element, label: match[1] || match[2] }] : [];
  });
  return matches.filter(({ element }, index) => {
    const next = matches[index + 1];
    if (!next || !element.contains(next.element)) return true;
    return Boolean(rangeFor(element, null, next.element).toString().trim());
  });
}

function rangeFor(root, start, end) {
  const range = document.createRange();
  range.selectNodeContents(root);
  if (start) range.setStartBefore(start);
  if (end) range.setEndBefore(end);
  return range;
}

function htmlFor(range) {
  const wrapper = document.createElement('div');
  wrapper.append(range.cloneContents());
  return wrapper.innerHTML;
}

function documentFor(transcript, format) {
  return templateFor(
    format === 'html'
      ? transcript
      : transcript
          .split(/\r?\n/)
          .map((line) => `<p>${escapeHtml(line)}</p>`)
          .join('')
  );
}

function questionRange(root, selected, next) {
  const footer = [...root.querySelectorAll('footer')].find(
    (element) =>
      !selected.contains(element) &&
      selected.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING &&
      (!next || element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING)
  );
  const range = rangeFor(root, selected, footer ?? next);
  if (selected.matches('section[data-cq-number]')) range.selectNode(selected);
  return range;
}

function questionEntries(root) {
  const entries = new Map();
  for (const entry of markers(root, numberPattern)) {
    if (entry.element.closest('header')?.parentNode === root) continue;
    const canonical = entry.element.closest('section[data-cq-number]');
    const element = canonical ?? entry.element;
    entries.set(element, { element, label: canonical?.dataset.cqNumber ?? entry.label });
  }
  return [...entries.values()];
}

export function parseWrittenCqs(transcript, format) {
  const root = documentFor(transcript, format).content;
  const questions = questionEntries(root).map(({ label, element }, index, entries) => {
    const next = entries[index + 1]?.element ?? null;
    const canonical = element.matches('section[data-cq-number]');
    const range = questionRange(root, element, next);
    const source = templateFor(htmlFor(range));
    const parts = Array(5).fill('');
    if (canonical) {
      for (const part of source.content.firstElementChild.children) {
        const slot = Number(part.dataset.cqPart);
        if (part.hasAttribute('data-cq-part') && Number.isInteger(slot) && slot >= 0 && slot < 5) {
          parts[slot] = part.innerHTML;
        }
      }
    } else {
      const subparts = markers(source.content, partPattern);
      parts[0] = htmlFor(rangeFor(source.content, null, subparts[0]?.element));
      subparts.forEach((entry, partIndex) => {
        const slot =
          'কখগঘ'.indexOf(entry.label) + 1 || 'abcd'.indexOf(entry.label.toLowerCase()) + 1;
        if (slot > 0)
          parts[slot] += htmlFor(
            rangeFor(source.content, entry.element, subparts[partIndex + 1]?.element)
          );
      });
    }
    return {
      label,
      parts,
      index,
      clearBoundary:
        canonical || element.matches('h1, h2, h3, h4') || parts.slice(1).every(Boolean),
      excerpt: templateFor(parts[0]).content.textContent.trim().replace(/\s+/g, ' ').slice(0, 120),
    };
  });
  const canDelete = questions.every((question) => question.clearBoundary);
  return questions.map((question) => ({ ...question, canDelete }));
}

function createQuestion(label, parts) {
  const section = document.createElement('section');
  section.dataset.cqNumber = label;
  for (const [slot, content] of parts.entries()) {
    const container = document.createElement('div');
    container.dataset.cqPart = String(slot);
    container.innerHTML = content;
    if (slot === 0 && !numberPattern.test(container.textContent)) {
      container.prepend(Object.assign(document.createElement('p'), { textContent: `${label}।` }));
    }
    if (slot > 0 && content.trim() && !partPattern.test(container.textContent)) {
      container.prepend(
        Object.assign(document.createElement('span'), { textContent: `(${partLabels[slot]}) ` })
      );
    }
    section.append(container);
  }
  return section;
}

export function nextWrittenCqLabel(questions) {
  const numbers = new Set(
    questions.map(({ label }) =>
      Number(label.replace(/[০-৯]/g, (digit) => '০১২৩৪৫৬৭৮৯'.indexOf(digit)))
    )
  );
  const highest = Math.max(0, ...numbers);
  const next =
    highest < 99
      ? highest + 1
      : Array.from({ length: 99 }, (_, i) => i + 1).find((number) => !numbers.has(number));
  return next?.toLocaleString('bn-BD', { useGrouping: false });
}

export function updateWrittenCq(transcript, format, { index, label }, parts) {
  const template = documentFor(transcript, format);
  const root = template.content;
  const questions = questionEntries(root);
  if (index === null) {
    if (label !== nextWrittenCqLabel(questions) || !parts?.some((part) => part.trim())) {
      throw new Error('নতুন প্রশ্নের লেখা বা উপকরণ যোগ করুন।');
    }
    const section = createQuestion(label, parts);
    const last = questions.at(-1)?.element;
    const footer = [...root.querySelectorAll('footer')].find(
      (element) => !last || last.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING
    );
    if (footer) footer.before(section);
    else root.append(section);
  } else {
    const selected = questions[index];
    if (!selected || selected.label !== label) throw new Error('প্রশ্নটি খুঁজে পাওয়া যায়নি।');
    const range = questionRange(root, selected.element, questions[index + 1]?.element);
    range.deleteContents();
    if (parts) range.insertNode(createQuestion(label, parts));
    if (!parts && !root.textContent.trim() && !root.querySelector('img, svg, table')) return '';
  }
  return template.innerHTML;
}

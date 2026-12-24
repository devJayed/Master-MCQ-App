import dynamic from 'next/dynamic';
import { InlineMath } from 'react-katex';

export const RichWrittenPaper = dynamic(() => import('./RichWrittenPaper'));

const bn = (number) => number.toLocaleString('bn-BD', { useGrouping: false });
const partLabels = ['ক', 'খ', 'গ', 'ঘ'];
const cell = 'border border-base-content/45 px-2 py-1.5';
const questionDivider = 'border-t border-base-content/25 pt-5';

function TranscribedQuestionBody({ lines }) {
  const stimulus = [];
  const parts = [];
  for (const line of lines) {
    const match = line.match(/^\s*(\([কখগঘ]\)|[কখগঘ][)।.])\s*(.*)$/);
    if (match) parts.push({ label: match[1], lines: [match[2]] });
    else (parts.at(-1)?.lines ?? stimulus).push(line);
  }

  return (
    <div className="min-w-0 space-y-3 break-words">
      {stimulus.join('\n').trim() && (
        <p className="whitespace-pre-wrap">{stimulus.join('\n').trim()}</p>
      )}
      {parts.length > 0 && (
        <ol className="space-y-1.5">
          {parts.map(({ label, lines }, index) => (
            <li key={index} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
              <span>{label}</span>
              <p className="whitespace-pre-wrap">{lines.join('\n').trim()}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function TranscribedQuestionPaper({ transcript }) {
  const questions = [];
  const introduction = [];
  for (const line of transcript.split(/\r?\n/)) {
    const match = line.match(/^\s*([০-৯0-9]{1,2})\s*(?:[।॥)]\s*|\.(?:\s+|$))(.*)$/);
    if (match) {
      questions.push({ number: match[1], lines: [match[2]] });
    } else {
      (questions.at(-1)?.lines ?? introduction).push(line);
    }
  }

  return (
    <article className="rounded-box border border-base-300 bg-base-100 p-3 leading-relaxed sm:p-6">
      {introduction.join('\n').trim() && (
        <p className="mb-5 whitespace-pre-wrap break-words">{introduction.join('\n').trim()}</p>
      )}
      {questions.length > 0 && (
        <ol className="space-y-5">
          {questions.map(({ number, lines }, index) => (
            <li
              key={index}
              className={`grid grid-cols-[auto_minmax(0,1fr)] gap-2 ${questionDivider}`}
            >
              <span className="font-bold">{number}।</span>
              <TranscribedQuestionBody lines={lines} />
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function QuestionTable({ caption, inputColumns, columns, rows }) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="mx-auto w-full border-collapse text-center text-sm">
        {caption && <caption className="caption-bottom pt-1">{caption}</caption>}
        <thead>
          {inputColumns && (
            <tr>
              <th className={cell} colSpan={inputColumns}>
                ইনপুট
              </th>
              <th className={cell}>আউটপুট</th>
            </tr>
          )}
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col" className={cell}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((value, column) => (
                <td key={columns[column]} className={`${cell} whitespace-pre-wrap`}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HtmlTableFigure() {
  return (
    <table className="mx-auto border-collapse text-center" lang="en">
      <caption lang="bn" className="mb-2">
        দৃশ্যকল্প-২
      </caption>
      <tbody>
        <tr>
          <th className={cell} colSpan={3}>
            HSC Exam-2026
          </th>
        </tr>
        <tr>
          <td className={cell} rowSpan={2}>
            <span
              aria-hidden="true"
              className="mx-auto mb-1 block h-16 w-12 border border-current"
            />
            logo.jpg
            <br />
            200×300 Px
          </td>
          <td className={cell} colSpan={2}>
            log<sub>b</sub>a<sup>c</sup>
          </td>
        </tr>
        <tr>
          <td className={`${cell} text-left`}>
            ICT
            <br />
            IS
            <br />
            FUN
          </td>
          <td className={`${cell} min-w-10`} />
        </tr>
      </tbody>
    </table>
  );
}

export default function WrittenQuestionPaper({ paper }) {
  return (
    <article className="rounded-box border border-base-300 bg-base-100 p-3 leading-relaxed sm:p-6">
      <header className="space-y-1 border-b border-base-300 pb-4 text-center">
        {paper.setLabel && <p className="font-semibold">{paper.setLabel}</p>}
        <h3 className="text-lg font-bold">তথ্য ও যোগাযোগ প্রযুক্তি (সৃজনশীল)</h3>
        <p>{bn(paper.year)} সালের সিলেবাস অনুযায়ী</p>
        <p>বিষয় কোড {paper.subjectCode}</p>
        <p>
          সময় {paper.duration} · পূর্ণমান {bn(paper.marks)}
        </p>
      </header>
      <p className="my-4 text-sm">
        ডান পাশের সংখ্যা প্রশ্নের পূর্ণমান জ্ঞাপক। প্রদত্ত উদ্দীপকগুলো মনোযোগসহকারে পড় এবং সংশ্লিষ্ট
        প্রশ্নগুলোর যথাযথ উত্তর দাও। যে কোনো পাঁচটি প্রশ্নের উত্তর দিতে হবে।
      </p>
      <ol className="space-y-5">
        {paper.questions.map((question, index) => (
          <li
            key={index}
            className={`grid grid-cols-[auto_minmax(0,1fr)] gap-2 ${questionDivider}`}
          >
            <span className="font-bold">{bn(index + 1)}।</span>
            <div className="min-w-0 space-y-3">
              {question.stimulus && <p className="whitespace-pre-line">{question.stimulus}</p>}
              {question.math && (
                <p className="overflow-x-auto">
                  <InlineMath math={question.math} />
                </p>
              )}
              {question.figure && <HtmlTableFigure />}
              {question.tables && (
                <div className={`grid gap-3 ${question.tables.length > 1 ? 'sm:grid-cols-2' : ''}`}>
                  {question.tables.map((table, index) => (
                    <QuestionTable key={index} {...table} />
                  ))}
                </div>
              )}
              <ol className="space-y-1.5">
                {question.parts.map((part, index) => (
                  <li
                    key={partLabels[index]}
                    className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2"
                  >
                    <span>({partLabels[index]})</span>
                    <span>{part}</span>
                    <span>
                      <span className="sr-only">নম্বর </span>
                      {bn(index + 1)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

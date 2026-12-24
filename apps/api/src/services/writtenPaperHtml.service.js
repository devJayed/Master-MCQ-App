const sanitizeHtml = require('sanitize-html');

const textTags = [
  'article',
  'section',
  'header',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'div',
  'p',
  'span',
  'br',
  'hr',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'sup',
  'sub',
  'ol',
  'ul',
  'li',
  'pre',
  'code',
  'figure',
  'figcaption',
  'img',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
];

const svgTags = [
  'svg',
  'g',
  'title',
  'desc',
  'path',
  'line',
  'polyline',
  'polygon',
  'circle',
  'ellipse',
  'rect',
  'text',
  'tspan',
];
const svgPresentation = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'fill-rule',
  'font-size',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'transform',
];
const svgPaint = /^(?:none|currentColor|transparent|[a-z]{1,20}|#[0-9a-f]{3,8})$/i;
const questionImage =
  /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/(?:v\d+\/)?mcq-master\/question-images\/[\w-]+\.(?:jpe?g|png|webp)$/;

function sanitizeWrittenPaperHtml(html, { resolveImage, allowCqMarkers = true } = {}) {
  return sanitizeHtml(html, {
    allowedTags: [...textTags, ...svgTags],
    allowedSchemes: ['https'],
    allowProtocolRelative: false,
    parser: { lowerCaseTags: false, lowerCaseAttributeNames: false },
    allowedAttributes: {
      ...Object.fromEntries(svgTags.map((tag) => [tag, svgPresentation])),
      '*': ['lang', 'dir', 'align'],
      span: allowCqMarkers ? ['data-latex', 'data-cq-marks'] : ['data-latex'],
      code: ['data-language'],
      section: allowCqMarkers ? ['data-cq-number'] : [],
      div: allowCqMarkers ? ['data-cq-part', 'data-cq-layout'] : ['data-cq-layout'],
      img: ['src', 'alt'],
      ol: ['start', 'type'],
      li: ['value'],
      th: ['colspan', 'rowspan', 'scope', 'valign', 'data-border'],
      td: ['colspan', 'rowspan', 'valign', 'data-border'],
      svg: [...svgPresentation, 'viewBox', 'preserveAspectRatio', 'role', 'aria-label'],
      path: [...svgPresentation, 'd'],
      line: [...svgPresentation, 'x1', 'x2', 'y1', 'y2'],
      polyline: [...svgPresentation, 'points'],
      polygon: [...svgPresentation, 'points'],
      circle: [...svgPresentation, 'cx', 'cy', 'r'],
      ellipse: [...svgPresentation, 'cx', 'cy', 'rx', 'ry'],
      rect: [...svgPresentation, 'x', 'y', 'width', 'height', 'rx', 'ry'],
      text: [...svgPresentation, 'x', 'y', 'dx', 'dy', 'rotate', 'xml:space'],
      tspan: [...svgPresentation, 'x', 'y', 'dx', 'dy', 'rotate', 'xml:space'],
    },
    nonTextTags: ['script', 'style', 'textarea', 'option', 'iframe', 'object', 'foreignObject'],
    exclusiveFilter: (frame) => frame.tag === 'img' && !questionImage.test(frame.attribs.src ?? ''),
    transformTags: {
      '*': (tagName, attribs) => {
        if (!['c', 'python', 'html', 'sql'].includes(attribs['data-language'])) {
          delete attribs['data-language'];
        }
        if (attribs['data-cq-layout'] !== 'row') delete attribs['data-cq-layout'];
        if (tagName === 'img' && resolveImage) attribs.src = resolveImage(attribs.src);
        if (attribs['data-cq-number'] && !/^[০-৯0-9]{1,2}$/u.test(attribs['data-cq-number'])) {
          delete attribs['data-cq-number'];
        }
        if (attribs['data-cq-part'] && !/^[0-4]$/.test(attribs['data-cq-part'])) {
          delete attribs['data-cq-part'];
        }
        if (attribs['data-cq-marks'] !== 'true') delete attribs['data-cq-marks'];
        for (const name of ['fill', 'stroke']) {
          if (attribs[name] && !svgPaint.test(attribs[name])) delete attribs[name];
        }
        for (const name of ['colspan', 'rowspan']) {
          if (attribs[name] && !/^[1-9][0-9]?$/.test(attribs[name])) delete attribs[name];
        }
        if (
          attribs['data-border'] &&
          !/^(?:none|(?:top|right|bottom|left)(?: (?:top|right|bottom|left)){0,3})$/.test(
            attribs['data-border']
          )
        ) {
          delete attribs['data-border'];
        }
        if (attribs.align && !/^(left|center|right|justify)$/.test(attribs.align)) {
          delete attribs.align;
        }
        if (attribs['data-latex']?.length > 2000) delete attribs['data-latex'];
        return { tagName, attribs };
      },
    },
  });
}

module.exports = { sanitizeWrittenPaperHtml };

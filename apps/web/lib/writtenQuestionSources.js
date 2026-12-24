const maxPdfBytes = 20 * 1024 * 1024;
const targetPageEdge = 2300;

export async function renderPdfPages(file, remainingPages, remainingBytes) {
  if (file.size > maxPdfBytes) {
    throw new Error('PDF ফাইলটি ২০ এমবির মধ্যে রাখুন।');
  }

  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url
  ).href;

  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    canvasMaxAreaInBytes: 64 * 1024 * 1024,
    stopAtErrors: true,
    useSystemFonts: true,
  });

  try {
    const pdf = await task.promise;
    if (pdf.numPages > remainingPages) {
      throw new Error('একটি প্রশ্নপত্রে সর্বোচ্চ ৮টি পৃষ্ঠা যোগ করা যাবে।');
    }

    const pages = [];
    let totalBytes = 0;
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: targetPageEdge / Math.max(original.width, original.height),
      });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));

      try {
        const canvasContext = canvas.getContext('2d', { alpha: false });
        if (!canvasContext) throw new Error('PDF-এর প্রিভিউ তৈরি করা যায়নি।');
        await page.render({ canvas, canvasContext, viewport, background: '#fff' }).promise;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
        if (!blob) throw new Error('PDF-এর পৃষ্ঠাটি ছবিতে রূপান্তর করা যায়নি।');
        totalBytes += blob.size;
        if (totalBytes > remainingBytes) {
          throw new Error('PDF থেকে তৈরি পৃষ্ঠাসহ সব ছবি মিলিয়ে ৪ এমবির মধ্যে রাখুন।');
        }

        pages.push({
          file: new File([blob], `${file.name}-${number}.jpg`, { type: 'image/jpeg' }),
          pdfSource: file,
          pdfPage: number,
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
    return pages;
  } catch (error) {
    if (error.name === 'PasswordException') {
      throw new Error('পাসওয়ার্ড সুরক্ষামুক্ত PDF বেছে নিন।');
    }
    if (error.name === 'InvalidPDFException') {
      throw new Error('PDF ফাইলটি খোলা যায়নি। অন্য একটি ফাইল বেছে নিন।');
    }
    throw error;
  } finally {
    await task.destroy();
  }
}

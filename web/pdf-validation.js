function normalizedText(text) {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function pageHasOneColumn(items, bounds) {
  const [left, bottom, right, top] = bounds;
  const firstX = items[0]?.transform[4];
  let baseline = Infinity;
  let endOfLine = -Infinity;
  return items.length > 0 && items.every(item => {
    const [a, b, c, d, x, y] = item.transform;
    if (![a, b, c, d, x, y, item.width, item.height].every(Number.isFinite)) return false;
    if (Math.abs(b) > 0.5 || Math.abs(c) > 0.5 || x < left || x + item.width > right ||
        y < bottom || y + item.height > top || y > baseline + 0.5) return false;

    if (baseline - y > 0.5) {
      if (Math.abs(x - firstX) > 1) return false;
      baseline = y;
      endOfLine = x + item.width;
      return true;
    }

    if (x < endOfLine - 1) return false;
    endOfLine = x + item.width;
    return true;
  });
}

export async function validateResumePdf(blob, rows) {
  const { getDocument, GlobalWorkerOptions, VerbosityLevel } = await import('./pdf-reader/pdf.min.mjs');
  GlobalWorkerOptions.workerSrc = new URL('./pdf-reader/pdf.worker.min.mjs', import.meta.url).href;
  const task = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    stopAtErrors: true,
    useWasm: false,
    verbosity: VerbosityLevel.ERRORS
  });

  try {
    const pdf = await task.promise;
    const pages = [];
    let oneColumn = pdf.numPages > 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent({ disableNormalization: true });
      const textItems = items.filter(item => typeof item.str === 'string');
      pages.push(textItems.map(item => item.str + (item.hasEOL ? '\n' : '')).join(''));
      oneColumn &&= pageHasOneColumn(textItems.filter(item => item.str.trim()), page.view);
    }
    const actual = normalizedText(pages.join(' '));
    const expected = normalizedText(rows.map(row => row.text).join(' '));
    const checks = [
      { label: 'Texto extraído do PDF', passed: Boolean(actual) },
      { label: 'Conteúdo completo e na ordem esperada', passed: Boolean(actual) && actual === expected },
      { label: 'Uma coluna com texto dentro da página', passed: oneColumn }
    ];
    return { passed: checks.every(check => check.passed), checks };
  } finally {
    await task.destroy();
  }
}

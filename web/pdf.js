const windows1252 = new Map([
  ['€', 128], ['‚', 130], ['ƒ', 131], ['„', 132], ['…', 133], ['†', 134], ['‡', 135],
  ['ˆ', 136], ['‰', 137], ['Š', 138], ['‹', 139], ['Œ', 140], ['Ž', 142], ['‘', 145],
  ['’', 146], ['“', 147], ['”', 148], ['•', 149], ['–', 150], ['—', 151], ['˜', 152],
  ['™', 153], ['š', 154], ['›', 155], ['œ', 156], ['ž', 158], ['Ÿ', 159]
]);
const lineWidth = 499;

function pdfString(text) {
  return Array.from(text, character => {
    const point = character.codePointAt(0);
    const byte = windows1252.get(character) ?? (point < 256 ? point : 63);
    return byte < 32 || byte > 126 || [40, 41, 92].includes(byte)
      ? '\\' + byte.toString(8).padStart(3, '0')
      : character;
  }).join('');
}

function wordWidth(text) {
  // Conservative advances for Helvetica and Helvetica-Bold, in em.
  return Array.from(text.normalize('NFD')).reduce((width, character) => {
    if (/\p{Mark}/u.test(character)) return width;
    if (/[ .,:;!ilI'|\x60]/.test(character)) return width + 0.37;
    if (/[MWmw@]/.test(character)) return width + 1.03;
    if (/[a-z0-9]/.test(character)) return width + 0.69;
    return width + 1.03;
  }, 0);
}

function wrap(text, size) {
  return text.normalize('NFC').split(/\r?\n/).flatMap(paragraph => {
    if (!paragraph.trim()) return [];
    const lines = [];
    let text = '';
    let width = 0;
    for (const word of paragraph.trim().split(/\s+/)) {
      const advance = wordWidth(word);
      if (text && (width + 0.37 + advance) * size > lineWidth) {
        lines.push({ text, size: Math.min(size, Math.floor(lineWidth / width * 100) / 100) });
        text = '';
        width = 0;
      }
      width += text ? 0.37 + advance : advance;
      text = text ? text + ' ' + word : word;
    }
    lines.push({ text, size: Math.min(size, Math.floor(lineWidth / width * 100) / 100) });
    return lines;
  });
}

export function createPdf(rows) {
  const streams = [[]];
  let y = 790;
  for (const row of rows) {
    y -= row.gap ?? 0;
    for (const { text, size } of wrap(row.text, row.size ?? 11)) {
      if (y < 53) {
        streams.push([]);
        y = 790;
      }
      streams.at(-1).push('BT /' + (row.bold ? 'F2' : 'F1') + ' ' + size + ' Tf 1 0 0 1 46 ' + y + ' Tm (' + pdfString(text) + ') Tj ET');
      y -= size + 4;
    }
  }

  const pages = streams.map((_, i) => (5 + i * 2) + ' 0 R').join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + pages + '] /Count ' + streams.length + ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  ];
  for (const [index, commands] of streams.entries()) {
    const stream = commands.join('\n') + '\n';
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (6 + index * 2) + ' 0 R >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream'
    );
  }
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  pdf += offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return new Blob([pdf], { type: 'application/pdf' });
}

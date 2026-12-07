import { copyFile, cp, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
await cp(new URL('web/', root), new URL('public/', root), { recursive: true });
await mkdir(new URL('public/pdf-reader/', root), { recursive: true });
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  await copyFile(new URL('node_modules/pdfjs-dist/legacy/build/' + file, root), new URL('public/pdf-reader/' + file, root));
}
await copyFile(new URL('node_modules/pdfjs-dist/LICENSE', root), new URL('public/pdf-reader/LICENSE', root));
await copyFile(new URL('node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js', root), new URL('public/passkey-browser.js', root));

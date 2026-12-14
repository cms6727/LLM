import test from 'node:test';
import assert from 'node:assert/strict';
import { readGuideFile, readScreenshotFile } from '../dist/inputs.js';

test('reads Korean UTF-8 guides locally and preserves lines', async () => {
  const text = 'Python 설치\n가상환경을 활성화합니다.';
  const result = await readGuideFile(new File([text], '안내.md', { type: 'text/plain' }));
  assert.equal(result.text, text);
  assert.equal(result.name, '안내.md');
});
test('rejects non UTF-8 and binary text files', async () => {
  await assert.rejects(readGuideFile(new File([new Uint8Array([0xff, 0xff])], 'bad.txt')), /UTF-8/);
  await assert.rejects(readGuideFile(new File(['hello\0binary'], 'bad.txt')), /바이너리/);
});
test('rejects empty or oversized guides', async () => {
  await assert.rejects(readGuideFile(new File([], 'empty.txt')), /내용이 없는/);
  await assert.rejects(readGuideFile(new File([' '.repeat(5)], 'empty.txt')), /찾지 못했습니다/);
  await assert.rejects(readGuideFile(new File(['a'.repeat(40001)], 'long.txt')), /40,000자/);
});
test('rejects unsupported and disguised formats', async () => {
  await assert.rejects(readGuideFile(new File(['file'], 'test.docx')), /지원|형식/);
  await assert.rejects(readGuideFile(new File(['file'], 'fake.pdf')), /올바른 PDF/);
  await assert.rejects(readScreenshotFile(new File(['<svg/>'], 'test.svg', { type: 'image/svg+xml' })), /PNG/);
});
test('checks image signatures, MIME types, and byte limits', async () => {
  await assert.rejects(readScreenshotFile(new File(['notpng'], 'fake.png', { type: 'image/png' })), /실제 파일/);
  await assert.rejects(readScreenshotFile(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png')), /5MB/);
  await assert.rejects(readGuideFile(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.pdf')), /10MB/);
});
test('returns image data only after decoding and dimension checks', async () => {
  const original = globalThis.createImageBitmap;
  let closed = false;
  globalThis.createImageBitmap = async () => ({ width: 640, height: 480, close: () => { closed = true; } });
  try {
    const file = new File([new Uint8Array([137,80,78,71,13,10,26,10])], 'screen.png', { type: 'image/png' });
    const result = await readScreenshotFile(file);
    assert.match(result.dataUrl, /^data:image\/png;base64,/);
    assert.equal(result.mimeType, 'image/png');
    assert.equal(closed, true);
    const guide = await readGuideFile(file);
    assert.equal(guide.text, '');
    assert.equal(guide.imageDataUrl, result.dataUrl);
  } finally { globalThis.createImageBitmap = original; }
});
test('rejects dimension bombs and damaged image decodes', async () => {
  const original = globalThis.createImageBitmap;
  const file = new File([new Uint8Array([137,80,78,71,13,10,26,10])], 'screen.png', { type: 'image/png' });
  try {
    globalThis.createImageBitmap = async () => ({ width: 12000, height: 12000, close() {} });
    await assert.rejects(readScreenshotFile(file), /2,400만/);
    globalThis.createImageBitmap = async () => { throw new Error('decode'); };
    await assert.rejects(readScreenshotFile(file), /이미지를 읽을 수/);
  } finally { globalThis.createImageBitmap = original; }
});

/** Local-only file parsing. PDF.js 5.6.205 (Apache-2.0), vendored with its license. */
export const LIMITS = Object.freeze({ imageBytes: 5 * 1024 * 1024, pdfBytes: 10 * 1024 * 1024, textChars: 40000, pdfPages: 30, imagePixels: 24000000 });
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const extension = file => String(file.name || '').split('.').pop().toLowerCase();
function checkFile(file) {
  if (!file || typeof file.arrayBuffer !== 'function' || !Number.isFinite(file.size)) throw new Error('파일을 선택해 주세요.');
  if (!file.size) throw new Error('내용이 없는 파일입니다.');
}
const starts = (bytes, signature) => signature.every((byte, i) => bytes[i] === byte);
function detectedImage(bytes) {
  if (starts(bytes, [137,80,78,71,13,10,26,10])) return 'image/png';
  if (starts(bytes, [255,216,255])) return 'image/jpeg';
  if (starts(bytes, [82,73,70,70]) && starts(bytes.subarray(8), [87,69,66,80])) return 'image/webp';
  return null;
}
function dataUrl(bytes, type) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:${type};base64,${btoa(binary)}`;
}
async function imageDimensions(file) {
  if (typeof createImageBitmap === 'function') {
    const image = await createImageBitmap(file);
    const size = { width: image.width, height: image.height };
    image.close();
    return size;
  }
  if (typeof Image === 'undefined') throw new Error('이 브라우저에서는 이미지를 읽을 수 없습니다.');
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error('손상된 이미지입니다. PNG 또는 JPEG로 다시 저장해 주세요.'));
      image.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}
export async function readScreenshotFile(file) {
  checkFile(file);
  if (file.size > LIMITS.imageBytes) throw new Error('이미지는 5MB 이하로 올려 주세요.');
  const expected = IMAGE_TYPES[extension(file)];
  if (!expected) throw new Error('화면 캡처는 PNG, JPEG, WEBP 형식만 지원합니다.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectedImage(bytes);
  if (mimeType !== expected || (file.type && file.type !== mimeType)) throw new Error('이미지 확장자와 실제 파일 형식이 다릅니다.');
  let size;
  try { size = await imageDimensions(file); }
  catch { throw new Error('이미지를 읽을 수 없습니다. 정상적인 PNG 또는 JPEG로 다시 저장해 주세요.'); }
  if (!size.width || !size.height || size.width > 12000 || size.height > 12000 || size.width * size.height > LIMITS.imagePixels) {
    throw new Error('이미지 크기가 너무 큽니다. 가로·세로 12,000픽셀 이하, 2,400만 픽셀 이하로 줄여 주세요.');
  }
  return { name: file.name, dataUrl: dataUrl(bytes, mimeType), mimeType };
}

async function readPdf(file) {
  if (file.size > LIMITS.pdfBytes) throw new Error('PDF는 10MB 이하로 올려 주세요.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder('ascii').decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw new Error('올바른 PDF 파일이 아닙니다.');
  const pdfjs = await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false,
    cMapUrl: new URL('./vendor/pdfjs/cmaps/', import.meta.url).href, cMapPacked: true,
    standardFontDataUrl: new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href });
  let pdf;
  try {
    pdf = await task.promise;
    if (pdf.numPages > LIMITS.pdfPages) throw new Error('PDF는 30쪽 이하로 나누어 올려 주세요.');
    const pageTexts = [];
    let total = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map(item => typeof item.str === 'string' ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      total += text.length;
      if (total > LIMITS.textChars) throw new Error('안내문은 40,000자 이하로 나누어 올려 주세요.');
      if (text) pageTexts.push(`[PDF ${i}쪽]\n${text}`);
      page.cleanup();
    }
    if (!pageTexts.length) throw new Error('이 PDF에서 텍스트를 찾지 못했습니다. 스캔 문서는 필요한 쪽을 이미지로 저장하고 AI 분석을 사용하거나 내용을 붙여 넣어 주세요.');
    const resultText = pageTexts.join('\n\n');
    if (resultText.length > LIMITS.textChars) throw new Error('페이지 표기를 포함해 40,000자를 초과합니다. PDF를 나누어 올려 주세요.');
    return { name: file.name, text: resultText, pages: pdf.numPages };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('암호가 설정된 PDF입니다. 암호를 해제한 사본을 올려 주세요.');
    if (error.name === 'InvalidPDFException' || error.name === 'MissingPDFException') throw new Error('PDF를 읽을 수 없습니다. 정상적인 파일인지 확인해 주세요.');
    throw error;
  } finally { await task.destroy(); }
}

export async function readGuideFile(file) {
  checkFile(file);
  const ext = extension(file);
  if (ext === 'pdf') return readPdf(file);
  if (IMAGE_TYPES[ext]) {
    const image = await readScreenshotFile(file);
    return { name: file.name, text: '', imageDataUrl: image.dataUrl };
  }
  if (!['txt', 'md'].includes(ext)) throw new Error('안내문은 PDF, TXT, MD, PNG, JPEG, WEBP 형식으로 올려 주세요.');
  if (file.size > 180000) throw new Error('안내문 파일이 너무 큽니다. 40,000자 이하로 나누어 주세요.');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).replace(/^\uFEFF/, ''); }
  catch { throw new Error('UTF-8 형식의 텍스트 파일로 다시 저장해 주세요.'); }
  if (text.includes('\0')) throw new Error('텍스트 파일에 바이너리 데이터가 들어 있습니다.');
  if (text.length > LIMITS.textChars) throw new Error('안내문은 40,000자 이하로 나누어 올려 주세요.');
  if (!text.trim()) throw new Error('파일에서 안내문 내용을 찾지 못했습니다.');
  return { name: file.name, text };
}

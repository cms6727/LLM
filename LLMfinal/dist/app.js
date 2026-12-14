import {lookupForInput} from './knowledge.js';
import {modelReady,refreshModel,callLocal,showSources} from './service-ui.js';
import { analyze, compareResults, DEMOS } from './engine.js';
import { readGuideFile, readScreenshotFile } from './inputs.js';
import { classifyLog, LABEL_INFO } from './classifier.js';
import { readCourseFiles, buildCourseGuide } from './course-inputs.js';

// 이 앱은 현재 탭의 메모리만 사용한다. 파일·키·실행 기록을 브라우저 저장소에 기록하지 않는다.
const $ = id => document.getElementById(id);
const statusText = { ready: '진행 가능', check: '추가 확인 필요', blocked: '문제 발견' };
const sourceText = { guide: '안내문', log: '실행 결과', environment: '환경 입력', screen: '화면 · AI 추출' };
const state = { result: null, ai: null, history: [], activeDemo: null, screenshot: null, guideImage: null, busy: false, changed: false, runNumber: 0, readingFiles: 0 };
let toastTimer;
let courseReadVersion = 0;
let courseDraft = null;
let courseAppliedSignature = '';

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = String(text);
  return el;
}
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
}
function setError(message = '') { $('form-error').textContent = message; $('form-error').hidden = !message; }
function setFileReading(reading) {
  state.readingFiles += reading ? 1 : -1;
  const pending = state.readingFiles > 0;
  $('submit-check').disabled = state.busy || pending;
  $('upload-guide').disabled = state.busy || pending;
  $('upload-screen').disabled = state.busy || pending;
  $('reset-input').disabled = state.busy || pending;
  document.querySelectorAll('.demo-button').forEach(button => { button.disabled = state.busy || pending; });
  syncCourseControls();
}
function updateCounter() { $('guide-counter').textContent = `${$('guide-text').value.length.toLocaleString('ko-KR')} / 40,000`; }
function markDirty() {
  updateCounter(); state.changed = true; $('rag-answer').hidden=true;
  if (state.result) { $('dirty-note').hidden = false; $('result-label').textContent = '재검증 필요'; }
}
function collectInput() {
  return { observations: $('confirmed-screen').value.trim(), guideText: $('guide-text').value.trim(), logText: $('log-text').value.trim(), environment: { os: $('env-os').value, pythonVersion: $('python-version').value.trim(), pythonInstalled: $('python-installed').value, venvActive: $('venv-active').value, packages: $('packages').value.trim() } };
}
function fillInput(input) {
  $('guide-text').value = input.guideText || ''; $('log-text').value = input.logText || '';
  const env = input.environment || {};
  $('env-os').value = env.os || 'unknown'; $('python-version').value = env.pythonVersion || '';
  $('python-installed').value = env.pythonInstalled || 'unknown'; $('venv-active').value = env.venvActive || 'unknown';
  $('packages').value = Array.isArray(env.packages) ? env.packages.join(', ') : env.packages || '';
  updateCounter();
}
function clearImages() {
  state.screenshot = null; state.guideImage = null; $('confirmed-screen').value=''; $('confirmed-screen-box').hidden=true; $('read-review').hidden=true;
  $('screen-preview').hidden = true; $('screen-image').removeAttribute('src'); $('screen-file').value = '';
  $('upload-screen').hidden = false; $('guide-image-info').hidden = true; $('guide-file').value = '';
  $('guide-file-info').textContent = 'PDF · TXT · MD · PNG · JPG · WEBP';
}
function clearResult() {
  state.result = null; state.ai = null; state.runNumber = 0; state.changed = false;
  $('results').hidden = true; $('empty-state').hidden = false; $('result-label').textContent = '입력 대기'; $('result-label').className = 'result-label';
  $('submit-check').querySelector('span').textContent = '검증 시작'; $('flow-input').className = 'current'; $('flow-analyze').className = ''; $('flow-recheck').className = '';
}
function selectDemo(demo) {
  if (state.busy) return;
  clearCourseReview();
  clearImages(); clearResult(); setError(); fillInput(demo.input); state.activeDemo = demo;
  document.querySelectorAll('.demo-button').forEach(button => button.classList.toggle('selected', button.dataset.demo === demo.id));
  $('guide-file-info').textContent = `예제 데이터 · ${demo.title}`;
  toast('시연용 데이터가 입력되었습니다. 검증 시작을 눌러 보세요.');
}
for (const demo of DEMOS) {
  const button = node('button', 'demo-button', demo.title); button.type = 'button'; button.dataset.demo = demo.id; button.title = demo.description || '';
  button.addEventListener('click', () => selectDemo(demo)); $('demo-buttons').append(button);
}

$('check-form').addEventListener('input', markDirty);
$('check-form').addEventListener('change', markDirty);

// 수업 자료는 파일 안의 명시된 텍스트만 읽는다. 선택한 항목을 확인하기 전에는 검사 입력을 바꾸지 않는다.
function selectedCourseItems() {
  if (!courseDraft) return [];
  return courseDraft.items.filter(item => item.selected);
}
function courseSelectionSignature() {
  return selectedCourseItems().map(item => item.id).sort().join('\n');
}
function syncCourseControls() {
  const locked = state.busy || state.readingFiles > 0;
  $('upload-course').disabled = locked;
  $('course-files').disabled = locked;
  $('clear-course').disabled = locked;
  $('course-items').querySelectorAll('input').forEach(el => { el.disabled = locked; });
  const signature = courseSelectionSignature();
  $('apply-course').disabled = locked || !signature || signature === courseAppliedSignature || !$('course-guide-preview').value.trim();
}
function updateCoursePreview() {
  const selected = selectedCourseItems();
  try {
    $('course-guide-preview').value = selected.length ? buildCourseGuide(selected) : '';
    $('course-error').hidden = true;
  } catch(error) {
    $('course-guide-preview').value = '';
    $('course-error').textContent = error.message;
    $('course-error').hidden = false;
  }
  $('course-selection-count').textContent = `${selected.length}개 선택 / 안내문 ${$('course-guide-preview').value.length.toLocaleString('ko-KR')}자`;
  syncCourseControls();
}
function clearCourseReview() {
  courseReadVersion += 1;
  courseDraft = null;
  courseAppliedSignature = '';
  $('course-files').value = '';
  $('course-review').hidden = true;
  $('course-items').replaceChildren();
  $('course-warnings').replaceChildren();
  $('course-status').textContent = '';
  $('course-error').textContent = '';
  $('course-error').hidden = true;
  $('course-guide-preview').value = '';
  syncCourseControls();
}
function renderCourseReview(parsed) {
  courseDraft = parsed;
  courseAppliedSignature = '';
  $('course-review').hidden = false;
  $('course-items').replaceChildren();
  $('course-warnings').replaceChildren();
  const names = parsed.documents.map(doc => `${doc.name} (${doc.units}개 구간)`);
  $('course-summary').textContent = names.join(' / ');
  for (const warning of parsed.warnings || []) $('course-warnings').append(node('p', 'warning-note', warning));
  for (const item of parsed.items) {
    const card = node('article', 'course-candidate');
    const label = node('label', 'course-choice');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox'; checkbox.checked = !!item.selected;
    const labelText = node('span', ''); labelText.append(node('strong', '', item.label || item.value));
    if (item.value && item.value !== item.label) labelText.append(node('code', 'course-value', item.value));
    label.append(checkbox, labelText); card.append(label);
    const source = item.source || {};
    const unit = ({ slide: '슬라이드', cell: '셀', line: '행' })[source.unit] || source.unit || '구간';
    card.append(node('p', 'course-source', `${source.file || '수업 자료'} / ${unit} ${source.index ?? ''}`));
    if (item.evidence) card.append(node('blockquote', 'course-evidence', item.evidence));
    checkbox.addEventListener('change', () => { item.selected = checkbox.checked; updateCoursePreview(); });
    $('course-items').append(card);
  }
  if (!parsed.items.length) $('course-items').append(node('p', 'course-empty', '추출할 실습 조건을 찾지 못했습니다. 개념 설명만 있거나 글자가 이미지로 들어간 PPT일 수 있습니다. 해당 실습의 코드 파일을 함께 추가하거나 필요한 조건을 안내문에 직접 입력하세요.'));
  $('course-status').textContent = parsed.items.length ? `${parsed.items.length}개의 조건 후보를 찾았습니다. 원문을 확인한 뒤 안내문에 반영하세요.` : '파일은 읽었지만 실습 조건으로 확인할 텍스트가 없었습니다.';
  updateCoursePreview();
}
$('upload-course').addEventListener('click', () => $('course-files').click());
$('clear-course').addEventListener('click', () => { if (!state.busy && !state.readingFiles) clearCourseReview(); });
$('course-files').addEventListener('change', async event => {
  const files = [...(event.target.files || [])];
  if (!files.length || state.busy || state.readingFiles) return;
  const version = ++courseReadVersion;
  $('course-error').hidden = true; $('course-error').textContent = '';
  $('course-status').textContent = 'PPT와 코드에서 실습 조건을 찾고 있습니다. 파일 크기에 따라 잠시 걸릴 수 있습니다.';
  setFileReading(true);
  try {
    const parsed = await readCourseFiles(files);
    if (version !== courseReadVersion) return;
    renderCourseReview(parsed);
  } catch (error) {
    if (version !== courseReadVersion) return;
    $('course-error').textContent = error.message || '수업 자료를 읽지 못했습니다. PPTX, PY, IPYNB 파일인지 확인해 주세요.';
    $('course-error').hidden = false;
    $('course-status').textContent = courseDraft ? '새 파일을 읽지 못했습니다. 이전 추출 결과를 유지합니다.' : '파일을 읽지 못했습니다.';
  } finally {
    setFileReading(false); event.target.value = '';
  }
});
$('apply-course').addEventListener('click', () => {
  if (state.busy || state.readingFiles || !courseDraft) return;
  const selected = selectedCourseItems();
  const signature = courseSelectionSignature();
  if (!selected.length || signature === courseAppliedSignature) return;
  const draft = $('course-guide-preview').value.trim();
  if (!draft) return;
  const before = $('guide-text').value.trim();
  const merged = [before, draft].filter(Boolean).join('\n\n');
  if (merged.length > 40000) {
    $('course-error').textContent = '기존 안내문과 합치면 40,000자를 넘습니다. 선택 항목을 줄이거나 기존 안내문을 정리한 뒤 다시 추가하세요.';
    $('course-error').hidden = false; return;
  }
  $('guide-text').value = merged;
  courseAppliedSignature = signature;
  state.activeDemo = null;
  $('apply-fixed-demo').hidden = true;
  document.querySelectorAll('.demo-button').forEach(button => button.classList.remove('selected'));
  $('guide-file-info').textContent = `수업 자료에서 확인한 ${selected.length}개 항목을 안내문에 추가했습니다.`;
  $('course-error').hidden = true;
  $('course-status').textContent = '선택한 조건을 기존 안내문 뒤에 추가했습니다. 아래에서 안내문과 실행 결과를 확인한 뒤 검증하세요.';
  markDirty(); syncCourseControls();
  toast('확인한 실습 조건을 안내문에 추가했습니다. 실행 결과와 환경을 넣고 검증하세요.');
  $('guide-text').focus({ preventScroll: true });
  $('input-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('upload-guide').addEventListener('click', () => $('guide-file').click());
$('upload-screen').addEventListener('click', () => $('screen-file').click());
$('guide-file').addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  setFileReading(true); setError();
  try {
    const parsed = await readGuideFile(file);
    if (parsed.text?.length > 40000) throw new Error('안내문이 40,000자를 넘습니다. 검증할 설치 절차 부분만 붙여 넣어 주세요.');
    $('read-review').hidden=true; state.guideImage = parsed.imageDataUrl ? { name: parsed.name, dataUrl: parsed.imageDataUrl } : null;
    if (parsed.text) $('guide-text').value = parsed.text;
    else if (state.guideImage) $('guide-text').value = '';
    $('guide-file-info').textContent = parsed.name + (parsed.pages ? ` · ${parsed.pages}쪽` : '');
    $('guide-image-info').hidden = !state.guideImage;
    $('guide-image-info').textContent = '첨부 이미지 읽기를 누르고 판독한 내용을 확인하세요.';
    markDirty(); toast(state.guideImage ? '첨부 이미지 읽기를 누르고 판독한 내용을 확인하세요.' : '안내문을 불러왔습니다. 추출된 내용을 확인해 주세요.');
  } catch (error) { setError(error.message || '안내문 파일을 읽지 못했습니다.'); }
  finally { setFileReading(false); event.target.value = ''; }
});
$('screen-file').addEventListener('change', async event => {
  const file = event.target.files?.[0]; if (!file) return;
  setError(); setFileReading(true);
  try {
    $('confirmed-screen').value=''; $('confirmed-screen-box').hidden=true; $('read-review').hidden=true; state.screenshot = await readScreenshotFile(file); $('screen-image').src = state.screenshot.dataUrl;
    $('screen-name').textContent = state.screenshot.name; $('screen-preview').hidden = false; $('upload-screen').hidden = true;
    markDirty(); toast('화면을 추가했습니다. 첨부 이미지 읽기를 누르고 판독한 내용을 확인하세요.');
  } catch (error) { setError(error.message || '화면 이미지를 읽지 못했습니다.'); }
  finally { setFileReading(false); event.target.value = ''; }
});
$('remove-screen').addEventListener('click', () => {
  $('confirmed-screen').value=''; $('confirmed-screen-box').hidden=true; $('read-review').hidden=true; state.screenshot = null; $('screen-preview').hidden = true; $('screen-image').removeAttribute('src'); $('upload-screen').hidden = false; markDirty();
});
$('reset-input').addEventListener('click', () => {
  if (state.busy || state.readingFiles) return;
  clearCourseReview();
  fillInput({}); clearImages(); clearResult(); setError(); state.activeDemo = null;
  document.querySelectorAll('.demo-button').forEach(button => button.classList.remove('selected'));
  toast('입력을 초기화했습니다. 기존 실행 기록은 현재 탭에 남아 있습니다.');
});

document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
}));
function setBusy(busy) {
  state.busy = busy; $('submit-check').disabled = busy; $('reset-input').disabled = busy;
  $('loading-state').hidden = !busy;
  // 분석 중 입력이 바뀌어 결과와 화면이 불일치하는 일을 막는다.
  $('check-form').querySelectorAll('input, textarea, select, button').forEach(el => { el.disabled = busy; }); $('read-images').disabled=busy||!modelReady;
  document.querySelectorAll('.demo-button').forEach(el => { el.disabled = busy; });
  $('apply-fixed-demo').disabled = busy;
  syncCourseControls();
  if (busy) { $('empty-state').hidden = true; $('results').hidden = true; $('result-label').textContent = '검증 중'; $('flow-input').className = 'done'; $('flow-analyze').className = 'current'; }
  else { $('results').hidden = !state.result; $('empty-state').hidden = !!state.result; }
}

$('check-form').addEventListener('submit', async event => {
  event.preventDefault(); if (state.busy || state.readingFiles) return; setError();
  const input = collectInput();
  if (!input.guideText && !state.guideImage) { setError('먼저 설치 안내문을 입력하거나 파일을 추가해 주세요.'); $('guide-text').focus(); return; }
  if (state.guideImage && !input.guideText) { setError('첨부 이미지 읽기로 안내문을 확인하거나 텍스트를 붙여 넣어 주세요.'); return; }
  const previous = state.result; let ai = null; let warning = '';
  setBusy(true); $('loading-description').textContent = '입력한 텍스트와 환경에서 단계별 조건과 근거를 확인합니다.';
  try {
    // 잠깐 양보해 로딩 상태가 화면에 먼저 그려지도록 한다.
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    if (!input.guideText.trim()) throw new Error('안내문에서 텍스트를 찾지 못했습니다. 절차를 직접 입력해 주세요.');
    const result = analyze(input); result.knowledge=lookupForInput(input); result.confirmedInput=structuredClone(input);
    try { result.errorClassification = await classifyLog(input.logText || input.observations || ''); }
    catch { result.errorClassification = {label:null,abstained:true,reason:'오류 분류 모델을 불러오지 못했습니다. 기본 검사는 계속 사용할 수 있습니다.'}; }
    result.warnings = [...(result.warnings || [])];
    if (warning) result.warnings.push(warning);
    if (state.screenshot && !input.observations) result.warnings.push('첨부한 화면의 내용은 해석하지 않았습니다. 현재 결과는 입력한 텍스트와 환경을 기준으로 합니다.');
    if (state.guideImage && !input.guideText) result.warnings.push('첨부한 안내문 이미지는 해석하지 않았습니다. 텍스트 칸에 입력한 안내문만 검증에 사용했습니다.');
    if (ai?.observations) result.warnings.push('화면에서 추출한 내용은 AI의 해석입니다. 원본 화면과 판단 근거를 함께 확인하세요.');
    state.runNumber += 1;
    const now = new Date();
    const entry = { id: now.getTime(), createdAt: now.toISOString(), result: structuredClone(result), ai: ai ? { explanation: ai.explanation || '', caveats: ai.caveats || [], workflow: ai.workflow || [] } : null, runNumber: state.runNumber, demo: state.activeDemo?.title || null, mode: ai ? '규칙 검증 + AI 보조 분석' : '규칙 기반 검증' };
    state.history.unshift(entry); state.history = state.history.slice(0, 10); state.result = result; state.ai = entry.ai; state.changed = false;
    $('history-count').textContent = state.history.length;
    renderResult(entry, previous ? compareResults(previous, result) : null);
    toast(previous ? '재검증을 마쳤습니다. 이전 결과와 변경된 상태를 확인하세요.' : '검증을 마쳤습니다. 판단 근거와 다음 행동을 확인하세요.');
  } catch (error) {
    setError(error.message || '검증 중 문제가 발생했습니다. 입력 자료를 확인해 주세요.');
    $('result-label').textContent = previous ? '이전 결과' : '입력 대기';
  } finally {
    setBusy(false);
    $('submit-check').querySelector('span').textContent = state.result ? '수정 내용 재검증' : '검증 시작';
    if (state.result) { $('flow-input').className = 'done'; $('flow-analyze').className = 'done'; $('flow-recheck').className = 'current'; }
    else { $('flow-input').className = 'current'; $('flow-analyze').className = ''; }
  }
});

function renderResult(entry, changes) {
  const result = entry.result; showSources(result.knowledge||[]); $('rag-answer').hidden=true; $('rag-status').textContent=modelReady?'문서 근거를 바탕으로 자체 모델에 설명을 요청할 수 있습니다.':'위의 문서 근거는 온라인에서도 사용 가능합니다. 생성 설명은 자체 모델 실행 PC에서 제공됩니다.'; $('explain-sources').disabled=!modelReady||!result.knowledge?.length;
  $('result-label').textContent = `${entry.runNumber}차 검증 완료`; $('result-label').className = 'result-label complete';
  $('result-time').textContent = new Date(entry.createdAt).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  $('result-mode').textContent = entry.mode; $('dirty-note').hidden = true;
  const counts = $('summary-counts'); counts.replaceChildren();
  for (const key of ['ready', 'check', 'blocked']) { const card = node('div', `count-card ${key}`); card.append(node('b', '', result.counts?.[key] ?? 0), node('span', '', statusText[key])); counts.append(card); }
  $('result-summary').textContent = result.summary || '';
  let prediction = document.getElementById('trained-prediction');
  if (!prediction) { prediction = node('section','warning-note'); prediction.id='trained-prediction'; $('result-summary').after(prediction); }
  prediction.replaceChildren();
  const learned = result.errorClassification;
  if (learned) {
    prediction.append(node('strong','', learned.label ? `학습 모델의 오류 분류 · ${LABEL_INFO[learned.label][0]}` : '학습 모델 · 추가 확인 필요'));
    prediction.append(node('p','',learned.label ? LABEL_INFO[learned.label][1] : learned.reason));
    const link=node('a','','학습 방법과 평가 결과 보기');link.href='./training.html';prediction.append(link);
  }
  $('next-action').textContent = result.nextAction || '각 단계의 근거를 확인하고 최신 실행 결과로 다시 검증하세요.';
  $('warnings').replaceChildren();
  for (const warning of result.warnings || []) $('warnings').append(node('p', 'warning-note', warning));
  $('changes').replaceChildren(); $('changes').hidden = changes === null;
  if (changes !== null) {
    $('changes').append(node('h3', '', '이전 검증과 비교'));
    if (!changes.length) $('changes').append(node('p', 'change-row', '단계 상태가 이전 검증과 같습니다. 근거가 충분히 바뀌었는지 확인하세요.'));
    for (const change of changes) {
      const row = node('div', 'change-row'); row.append(node('b', '', change.title), node('span', '', `${statusText[change.from] || change.from || '없음'} → ${statusText[change.to] || change.to || '없음'}`)); $('changes').append(row);
    }
  }
  $('steps').replaceChildren();
  (result.steps || []).forEach((step, index) => {
    const card = node('article', `step-card ${step.status}`);
    const heading = node('div', 'step-header'); const titles = node('div', 'step-title-group'); titles.append(node('h3', '', step.title));
    heading.append(node('span', 'step-number', String(index + 1).padStart(2, '0')), titles, node('span', `step-status ${step.status}`, statusText[step.status] || '추가 확인 필요'));
    card.append(heading, node('p', 'step-reason', step.reason));
    if (step.commands?.length) {
      const commands = node('div', 'commands-area'); commands.append(node('p', 'command-label', '직접 확인할 명령 · 자동 실행하지 않음'));
      for (const command of step.commands) {
        const box = node('div', 'command-box'); const copy = node('button', 'copy-button', '복사'); copy.type = 'button'; copy.setAttribute('aria-label', `${command} 명령 복사`);
        copy.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(command); copy.textContent = '복사됨'; setTimeout(() => { copy.textContent = '복사'; }, 1800); }
          catch { toast('클립보드에 접근할 수 없습니다. 명령을 선택해 직접 복사해 주세요.'); }
        });
        box.append(node('code', '', command), copy); commands.append(box);
      }
      card.append(commands);
    }
    const details = node('details', 'evidence-details'); details.open = step.status === 'blocked';
    details.append(node('summary', '', `판단 근거 ${step.evidence?.length || 0}개 확인`));
    const evidence = node('div', 'evidence-list');
    if (!step.evidence?.length) evidence.append(node('p', 'field-hint', '아직 확인 가능한 근거가 없습니다.'));
    for (const item of step.evidence || []) {
      const itemEl = node('div', 'evidence-item'), meta = node('div', 'evidence-meta');
      meta.append(node('span', 'source-badge', sourceText[item.source] || item.source || '입력 자료'), node('span', '', item.location || ''));
      itemEl.append(meta, node('blockquote', '', item.quote || '')); evidence.append(itemEl);
    }
    details.append(evidence); card.append(details); $('steps').append(card);
  });
  $('ai-explanation').hidden = !entry.ai; $('ai-explanation-text').textContent = entry.ai?.explanation || '';
  $('ai-caveats').replaceChildren(); for (const caveat of entry.ai?.caveats || []) $('ai-caveats').append(node('p', '', caveat));
  if (entry.ai?.workflow?.length) {
    const workflow = node('div', 'ai-workflow'); workflow.append(node('h4', '', 'AI가 정리한 절차 · 보조 정보'));
    for (const step of entry.ai.workflow) {
      const item = node('div', 'ai-workflow-step'); item.append(node('strong', '', step.title));
      if (step.prerequisites?.length) item.append(node('p', '', `선행 조건: ${step.prerequisites.join(' · ')}`));
      item.append(node('blockquote', '', step.evidenceQuote || '')); workflow.append(item);
    }
    $('ai-caveats').append(workflow);
  }
  $('apply-fixed-demo').hidden = !state.activeDemo?.fixedInput;
}

$('apply-fixed-demo').addEventListener('click', () => {
  if (!state.activeDemo?.fixedInput || state.busy) return;
  fillInput(state.activeDemo.fixedInput); markDirty();
  $('guide-file-info').textContent = '해결 후 예제 · 실제 실행 결과가 아닌 시연 데이터';
  toast('해결 후 시연 데이터를 적용했습니다. 수정 내용 재검증을 눌러 비교하세요.');
});
$('nav-work').addEventListener('click', () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); $('main').scrollIntoView({ behavior: 'smooth' }); });
$('nav-help').addEventListener('click', () => $('help-dialog').showModal());
$('nav-history').addEventListener('click', () => {
  $('history-list').replaceChildren();
  if (!state.history.length) $('history-list').append(node('div', 'history-empty', '아직 검증 기록이 없습니다. 첫 검증을 시작해 보세요.'));
  for (const entry of state.history) {
    const card = node('article', 'history-item'); card.append(node('h3', '', `${entry.runNumber}차 검증 · ${entry.demo || '직접 입력한 자료'}`));
    card.append(node('p', '', new Date(entry.createdAt).toLocaleString('ko-KR') + ' · ' + entry.mode));
    const counts = node('div', 'history-counts'); for (const key of ['ready', 'check', 'blocked']) counts.append(node('span', '', `${statusText[key]} ${entry.result.counts?.[key] || 0}`));
    card.append(counts, node('p', '', entry.result.summary || ''));
    const download = node('button', 'text-button', '이 결과 저장'); download.addEventListener('click', () => exportEntry(entry)); card.append(download); $('history-list').append(card);
  }
  $('history-dialog').showModal();
});
function exportEntry(entry) {
  // 내보내는 객체를 명시해 API 키와 첨부 이미지가 섞이지 않도록 한다.
  const content = { project: 'InstructionGap', createdAt: entry.createdAt, mode: entry.mode, demoData: !!entry.demo, result: entry.result, aiCommentary: entry.ai };
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob), link = node('a'); link.href = url;
  link.download = `InstructionGap_${entry.createdAt.replace(/[:.]/g, '-')}.json`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('export-json').addEventListener('click', () => { if (state.history[0]) exportEntry(state.history[0]); });
$('print-report').addEventListener('click', () => {
  const details = [...$('results').querySelectorAll('details')], wasOpen = details.map(item => item.open);
  details.forEach(item => { item.open = true; }); window.print();
  details.forEach((item, index) => { item.open = wasOpen[index]; });
});

let readingModel=false,readSnapshot=null;
$('refresh-model').onclick=()=>{if(!state.busy&&!readingModel)refreshModel();};
$('read-images').onclick=async()=>{
 if(state.busy||readingModel||state.readingFiles)return;
 const images=[...(state.guideImage?[{...state.guideImage,role:'guide'}]:[]),...(state.screenshot?[{...state.screenshot,role:'screen'}]:[])];
 if(!images.length){toast('먼저 안내문 사진 또는 화면 캡처를 추가하세요.');return;}
 if(images.some(i=>!/^data:image\/(png|jpeg);/.test(i.dataUrl))){setError('자체 모델 판독에는 PNG 또는 JPEG를 사용하세요.');return;}
 readingModel=true;setBusy(true);$('read-review').hidden=true;$('read-status').textContent='PC의 모델이 이미지를 읽고 있습니다. 처음에는 더 오래 걸릴 수 있습니다.';
 try{const data=await callLocal('analyze',{input:{guideText:'',logText:''},images});$('read-guide').value=data.extractedGuide||'';$('read-screen').value=data.observations||'';readSnapshot={guide:state.guideImage,screen:state.screenshot};$('read-review').hidden=false;$('read-status').textContent='읽은 글자를 원본과 비교하고 아래 확인 버튼을 누르세요. 아직 검사에 반영되지 않았습니다.';}
 catch(e){$('read-status').textContent=e.message;}
 finally{readingModel=false;setBusy(false);$('result-label').textContent=state.result?`${state.runNumber}차 검증 결과`:'입력 대기';if(!state.result){$('flow-input').className='current';$('flow-analyze').className='';}}
};
$('accept-read').onclick=()=>{
 if(!readSnapshot||readSnapshot.guide!==state.guideImage||readSnapshot.screen!==state.screenshot){setError('이미지가 바뀌었습니다. 다시 읽어 주세요.');return;}
 if(state.guideImage){if(!$('read-guide').value.trim()){setError('안내문 판독이 비어 있습니다. 내용을 직접 입력하거나 다시 읽어 주세요.');return;}$('guide-text').value=$('read-guide').value;}
 $('confirmed-screen').value=$('read-screen').value;$('confirmed-screen-box').hidden=!$('confirmed-screen').value.trim();$('read-review').hidden=true;markDirty();$('read-status').textContent='확인한 내용을 반영했습니다. 검증 시작을 누르세요.';
};
let explaining=false;
$('explain-sources').onclick=async()=>{
 if(explaining||state.busy||!state.result||!modelReady)return;
 if(state.changed){toast('입력이 바뀌었습니다. 먼저 재검증하세요.');return;}
 const result=state.result,signature=JSON.stringify(collectInput());explaining=true;$('explain-sources').disabled=true;$('rag-answer').hidden=true;$('rag-status').textContent='검색한 문서 근거로 설명을 생성하고 있습니다.';
 try{const input=result.confirmedInput;const data=await callLocal('explain',{input:{guideText:input.guideText,logText:[input.logText,input.observations].filter(Boolean).join('\n')}});if(state.result!==result||JSON.stringify(collectInput())!==signature){$('rag-status').textContent='입력이 바뀌어 이전 설명을 적용하지 않았습니다.';return;}$('rag-answer').replaceChildren(node('strong','',data.generation==='extractive-fallback'?'검토한 문서 요약 · 생성 답변 대체':'문서 기반 모델 설명 · 참고용'),node('p','',data.answer),node('p','field-hint',data.notice||''));for(const source of data.sources){const a=node('a','',source.title);a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';$('rag-answer').append(a);}$('rag-answer').hidden=false;result.groundedExplanation=data;const entry=state.history.find(e=>e.id===state.history[0]?.id);if(entry)entry.result.groundedExplanation=data;$('rag-status').textContent='원문 출처와 함께 확인하세요. 단계 상태는 규칙 검사 결과를 유지합니다.';}
 catch(e){$('rag-status').textContent=e.message;}
 finally{explaining=false;$('explain-sources').disabled=!modelReady;}
};
refreshModel();

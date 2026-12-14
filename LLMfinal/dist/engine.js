/**
 * InstructionGap의 보수적 상태 판정기.
 * 입력한 문서/로그는 실행할 명령이 아니라 비교할 자료다. 이 모듈은 네트워크,
 * 파일 시스템, eval, shell을 사용하지 않으며 확인하지 못한 항목을 통과시키지 않는다.
 */
const VERSION = /\d+\.\d+(?:\.\d+)?/;
const SAFE_PACKAGE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
const SAFE_MODULE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const STATUS_TEXT = { ready: '진행 가능', check: '추가 확인 필요', blocked: '문제 발견' };
const PACKAGE_ALIASES = { sklearn: 'scikit-learn', pil: 'pillow', cv2: 'opencv-python', yaml: 'pyyaml' };
const normalizePackage = value => {
  const name = String(value).trim().toLowerCase().replaceAll('_', '-');
  return PACKAGE_ALIASES[name] || name;
};
const text = value => typeof value === 'string' ? value.slice(0, 100000) : '';
const unique = items => [...new Set(items)];
const cleanTitle = line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim().slice(0, 100);

function linesOf(value, source) {
  return text(value).split(/\r?\n/).map((quote, index) => ({
    source, location: `${index + 1}행`, quote
  })).filter(line => line.quote.trim());
}
function matching(lines, pattern) { return lines.filter(line => pattern.test(line.quote)); }
function envEvidence(key, value) {
  return value && value !== 'unknown' ? [{ source: 'environment', location: key, quote: String(value) }] : [];
}
function dedupeEvidence(items) {
  const seen = new Set();
  return items.filter(item => {
    const key = `${item.source}|${item.location}|${item.quote}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 14);
}
function compareVersion(a, b) {
  const av = a.split('.').map(Number), bv = b.split('.').map(Number);
  for (let i = 0; i < Math.max(av.length, bv.length); i++) {
    if ((av[i] || 0) !== (bv[i] || 0)) return Math.sign((av[i] || 0) - (bv[i] || 0));
  }
  return 0;
}
function satisfies(version, operator, wanted) {
  const order = compareVersion(version, wanted);
  if (operator === '>=') return order >= 0;
  if (operator === '<=') return order <= 0;
  if (operator === '>') return order > 0;
  if (operator === '<') return order < 0;
  // 안내문의 3.11은 3.11.x 계열을 뜻한다. 3.11.0으로 강제하지 않는다.
  return version.split('.').slice(0, wanted.split('.').length).join('.') === wanted;
}
function versionRequirements(guideLines) {
  const requirements = [];
  for (const line of guideLines) {
    const pattern = /\bPython\s*(?:버전\s*)?(>=|<=|==|>|<|=)?\s*v?(\d+\.\d+(?:\.\d+)?)(?:\s*(\+|이상|이하))?/gi;
    for (const match of line.quote.matchAll(pattern)) {
      requirements.push({ version: match[2], operator: match[3] === '+' || match[3] === '이상' ? '>=' : match[3] === '이하' ? '<=' : match[1] || '==', line });
    }
  }
  return requirements;
}

function classifyGuide(guideLines) {
  const groups = { python: [], venv: [], packages: [], verify: [], manual: [] };
  for (const line of guideLines) {
    const value = line.quote;
    if (/\bvenv\b|virtualenv|가상\s*환경|conda\s+activate/i.test(value)) groups.venv.push(line);
    else if (/\bpip3?\s+install\b|패키지.*설치|라이브러리.*설치|requirements\.txt/i.test(value)) groups.packages.push(line);
    else if (/\bimport\s+[A-Za-z_]|\bpython3?\s+(?:[^\s]+\.py|-[cm]\s+(?!pip\b|venv\b))|실행\s*(?:확인|검증)|테스트\s*실행|프로그램.*실행/i.test(value)) groups.verify.push(line);
    else if (/\bpython\b|파이썬/i.test(value)) groups.python.push(line);
    else if (/^\s*(?:\d+[.)]|[-*•])\s+\S/.test(value) || /설치|다운로드|실행|설정|확인|복사|이동/.test(value)) groups.manual.push(line);
  }
  return groups;
}

function importedModules(lines) {
  const modules = [];
  for (const line of lines) {
    // from pandas import DataFrame에서 DataFrame을 설치 대상 모듈로 오인하지 않는다.
    const remaining = line.quote.replace(/\bfrom\s+([A-Za-z_][A-Za-z0-9_.]*)\s+import\s+/g, (_, module) => {
      if (SAFE_MODULE.test(module)) modules.push({ module, evidence: line });
      return ' ';
    });
    const imports = /\bimport\s+([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:\s+as\s+[A-Za-z_][A-Za-z0-9_]*)?)*)/g;
    for (const match of remaining.matchAll(imports)) {
      for (const item of match[1].split(',')) {
        const module = item.trim().split(/\s+as\s+/)[0];
        if (SAFE_MODULE.test(module)) modules.push({ module, evidence: line });
      }
    }
  }
  return modules;
}

function importSuccesses(lines) {
  const result = [];
  for (const line of lines) {
    // 출력 행만 읽는다. print('IMPORT_OK ...')가 포함된 명령 자체는 성공 근거가 아니다.
    const marker = line.quote.trim().match(/^IMPORT_OK(?:\s+([A-Za-z_][A-Za-z0-9_.]*(?:[\s,]+[A-Za-z_][A-Za-z0-9_.]*)*))?\s*$/);
    const qualified = line.quote.trim().match(/^import\s+([A-Za-z_][A-Za-z0-9_.]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_.]*)*)\s*[:=]\s*(?:OK|SUCCESS|성공)\s*$/i);
    if (marker || qualified) {
      const modules = ((marker?.[1] || qualified?.[1]) || '').split(/[\s,]+/).filter(value => SAFE_MODULE.test(value));
      result.push({ modules, evidence: line });
    }
  }
  return result;
}

function packageRequirements(lines, observations) {
  const map = new Map();
  let opaque = false;
  const add = (name, operator, version, evidence, fromImport = false) => {
    if (!SAFE_PACKAGE.test(name)) { opaque = true; return; }
    const normalized = normalizePackage(name);
    const old = map.get(normalized);
    const next = { name: normalized, operator: operator || '', version: version || '', evidence: old ? [...old.evidence, evidence] : [evidence], fromImport };
    if (old?.version && !version) Object.assign(next, { operator: old.operator, version: old.version });
    map.set(normalized, next);
  };
  for (const line of lines) {
    const install = line.quote.match(/\bpip3?\s+install\s+([^#\r\n]+)/i);
    if (install) {
      // 인라인 코드의 닫는 기호나 한국어 설명은 pip 인자가 아니다.
      // 예: `pip install pandas` 또는 pip install pandas 로 설치합니다.
      const tokens = install[1].split(/[`“”]/)[0].trim().split(/\s+/);
      for (const token of tokens) {
        if (/[가-힣]/.test(token)) break;
        if (/^-(?:r|e|c)$|requirements\.txt|https?:\/\/|[;&|$<>`]/.test(token) && !/^[A-Za-z0-9_.-]+(?:>=|<=|==|>|<)\d+(?:\.\d+)*$/.test(token)) { opaque = true; continue; }
        if (/^--(?:upgrade|user|no-cache-dir)$|^-U$/.test(token)) continue;
        const packageMatch = token.match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)(?:(==|>=|<=|>|<)(\d+(?:\.\d+)*))?$/);
        if (packageMatch) add(packageMatch[1], packageMatch[2], packageMatch[3], line);
        else opaque = true;
      }
    }
    for (const imported of importedModules([line])) {
      const root = imported.module.split('.')[0];
      // 표준 라이브러리는 pip 설치 대상으로 만들지 않는다.
      if (!['sys', 'os', 'json', 're', 'math', 'pathlib', 'venv', 'subprocess', 'datetime', 'time', 'unittest', 'typing', 'collections'].includes(root)) add(root, '', '', line, true);
    }
  }
  for (const line of observations) {
    const missing = line.quote.match(/No module named\s+['"]([^'"]+)['"]/i);
    if (missing) add(missing[1].split('.')[0], '', '', line, true);
  }
  return { requirements: [...map.values()], opaque };
}

function installedPackageMap(environment, observationLines) {
  const result = new Map();
  for (const line of linesOf(environment.packages || '', 'environment')) {
    for (const token of line.quote.split(/[,;\n]/)) {
      const match = token.trim().match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)(?:\s*(?:==|=|:)\s*|\s+)?(\d+(?:\.\d+)*(?:[A-Za-z0-9.-]*)?)?$/);
      if (match) result.set(normalizePackage(match[1]), { version: match[2] || '', evidence: { ...line, location: `설치 패키지 · ${line.location}` } });
    }
  }
  for (const line of observationLines) {
    // pip list의 한 행 또는 명시적인 설치 성공 결과만 설치 근거로 인정한다.
    const row = line.quote.trim().match(/^([A-Za-z0-9][A-Za-z0-9_.-]*)\s+(\d+\.\d+(?:\.\d+)?)(?:\s+.*)?$/);
    if (row && !/^Python$/i.test(row[1])) result.set(normalizePackage(row[1]), { version: row[2], evidence: line });
    if (/Successfully installed\s/i.test(line.quote)) {
      const tail = line.quote.split(/Successfully installed\s/i)[1];
      for (const match of tail.matchAll(/(?:^|\s)([A-Za-z0-9][A-Za-z0-9_.-]*?)-(\d+(?:\.\d+)+(?:[A-Za-z0-9.]*)?)(?=\s|$)/g)) {
        result.set(normalizePackage(match[1]), { version: match[2], evidence: line });
      }
    }
  }
  return result;
}

/** 입력 구조의 값만 비교하며 문서에 적힌 명령이나 지시를 실행하지 않는다. */
export function analyze(input = {}) {
  input = input && typeof input === 'object' ? input : {};
  const guide = text(input.guideText), log = text(input.logText), screen = text(input.observations);
  const env = input.environment && typeof input.environment === 'object' ? input.environment : {};
  const guideLines = linesOf(guide, 'guide');
  const observationLines = [...linesOf(log, 'log'), ...linesOf(screen, 'screen')];
  const groups = classifyGuide(guideLines);
  const warnings = [];
  const steps = [];
  const recognized = ['python', 'venv', 'packages', 'verify'].some(key => groups[key].length);
  const makeStep = (id, title, ownStatus, reason, evidence = [], commands = [], dependsOn = []) => {
    let status = ownStatus;
    const dependencies = steps.filter(step => dependsOn.includes(step.id));
    const blocked = dependencies.find(step => step.status === 'blocked');
    const unchecked = dependencies.find(step => step.status === 'check');
    if (blocked) {
      status = 'blocked';
      reason = `선행 단계 ‘${blocked.title}’의 문제부터 해결해야 합니다. ${reason}`;
      evidence = [...evidence, ...blocked.evidence.filter(item => item.source !== 'guide')];
    } else if (unchecked && ownStatus === 'ready') {
      status = 'check';
      reason = `선행 단계 ‘${unchecked.title}’를 먼저 확인해야 합니다. ${reason}`;
    }
    const step = { id, title, status, reason, evidence: dedupeEvidence(evidence), commands, dependsOn };
    steps.push(step);
    return step;
  };

  if (!guide.trim()) {
    makeStep('guide-required', '안내문 입력', 'check', '비교할 설치 안내문을 붙여 넣거나 문서를 추가하세요. 현재 로그만으로 전체 설치 절차를 추정하지 않습니다.');
    warnings.push('안내문이 없어 절차 검증을 시작하지 않았습니다.');
  } else if (!recognized) {
    makeStep('unsupported-guide', 'Python 설치 절차 확인', 'check', '이 안내문에서는 지원하는 Python·가상환경·패키지 설치 단계를 찾지 못했습니다. Python 개발 환경 안내문을 입력하거나 내용을 직접 확인하세요.', guideLines.slice(0, 3));
    warnings.push('현재 자동 판정 범위는 Python 개발 환경 설정입니다.');
  } else {
    // 1. 설치 여부와 버전은 별도로 검증한다. 설치 체크 하나가 버전 충족의 근거는 아니다.
    const pythonGuide = groups.python.length ? groups.python : [...groups.venv, ...groups.packages, ...groups.verify].slice(0, 1);
    const missingPython = matching(observationLines, /(?:\bpython(?:3)?\b|\bpy\b).*(?:not recognized|not found|command not found|인식되지|찾을 수 없)|command not found:\s*(?:python3?|py)\b/i);
    const observedVersions = observationLines.flatMap(line => {
      const match = line.quote.match(/^\s*Python\s+(\d+\.\d+(?:\.\d+)?)(?:\s|$)/i);
      return match ? [{ version: match[1], evidence: line }] : [];
    });
    const manualVersion = text(env.pythonVersion).match(VERSION)?.[0] || '';
    const version = observedVersions.at(-1)?.version || manualVersion;
    const versionEvidence = [...observedVersions.map(item => item.evidence), ...envEvidence('Python 버전', env.pythonVersion)];
    const pythonEvidence = [...pythonGuide, ...missingPython, ...versionEvidence, ...envEvidence('Python 설치 여부', env.pythonInstalled)];
    const constraints = versionRequirements(guideLines);
    let pythonStatus = 'check', pythonReason = 'Python 설치 여부를 확인할 출력이 없습니다. 아래 명령 결과를 입력해 주세요.';
    if (missingPython.length && observedVersions.length) {
      pythonReason = 'Python 실행 실패와 버전 출력이 함께 있습니다. 서로 다른 시점·터미널·인터프리터의 결과인지 확인하고 현재 출력만 다시 입력하세요.';
      warnings.push('Python 관련 로그에 성공과 실패가 함께 있어 현재 상태를 확정하지 않았습니다.');
    } else if (observedVersions.some(item => compareVersion(item.version, observedVersions[0].version) !== 0)) {
      pythonReason = '서로 다른 Python 버전 출력이 함께 있습니다. 현재 작업에 사용하는 터미널·인터프리터의 버전만 다시 입력하세요.';
      warnings.push('로그 또는 화면에 서로 다른 Python 버전이 있어 임의로 하나를 선택하지 않았습니다.');
    } else if (missingPython.length) {
      pythonStatus = 'blocked';
      pythonReason = '터미널에서 Python 명령을 찾지 못했습니다. Python 설치 여부와 PATH, 사용 중인 터미널을 확인하세요.';
      if (env.pythonInstalled === 'yes' || manualVersion) warnings.push('수동 입력한 Python 설치 정보와 현재 오류 로그가 다릅니다. 오류를 해결한 뒤 새 로그로 재검사하세요.');
    } else if (env.pythonInstalled === 'no' && observedVersions.length) {
      pythonReason = '미설치로 선택했지만 Python 버전 출력이 있습니다. 현재 사용하는 인터프리터와 수동 입력을 일치시켜 주세요.';
      warnings.push('Python 설치 여부와 버전 출력이 충돌합니다.');
    } else if (env.pythonInstalled === 'no') {
      pythonStatus = 'blocked'; pythonReason = 'Python이 설치되지 않은 상태로 입력했습니다. 안내문에 맞는 Python을 설치한 뒤 새 터미널에서 버전을 확인하세요.';
    } else if (manualVersion && observedVersions.length && compareVersion(manualVersion, version) !== 0) {
      pythonReason = `수동 버전 ${manualVersion}과 출력 버전 ${version}이 다릅니다. 사용할 인터프리터를 확인하세요.`;
      warnings.push('수동 Python 버전과 로그의 Python 버전이 다릅니다.');
    } else if (version || env.pythonInstalled === 'yes') {
      if (constraints.length && !version) pythonReason = '설치 여부는 입력됐지만 안내문의 Python 버전 조건을 비교할 버전 정보가 없습니다.';
      else {
        const failure = constraints.find(requirement => !satisfies(version, requirement.operator, requirement.version));
        if (failure) {
          pythonStatus = 'blocked';
          pythonReason = `Python ${version}은 안내문의 ${failure.operator} ${failure.version} 조건을 충족하지 않습니다. 프로젝트에서 사용할 버전을 맞추세요.`;
        } else {
          pythonStatus = 'ready'; pythonReason = version ? `입력된 Python ${version}${constraints.length ? '이 안내문의 버전 조건을 충족합니다.' : ' 실행 정보를 확인했습니다.'}` : '수동으로 확인한 Python 설치 상태를 근거로 합니다. 실제 실행 버전은 별도 확인할 수 있습니다.';
        }
      }
    }
    makeStep('python', 'Python 설치 및 버전', pythonStatus, pythonReason, pythonEvidence, env.os === 'windows' ? ['python --version', 'py --version'] : ['python3 --version']);

    // 2. 프롬프트 (.venv)만으로 인터프리터 일치를 확정하지 않는다.
    if (groups.venv.length) {
      const venvPositive = matching(observationLines, /\bvenv[_ ]active\s*[:=]\s*(?:true|yes)\b|sys\.prefix\s*!=\s*sys\.base_prefix\s*[:=]\s*True\b/i);
      const venvNegative = matching(observationLines, /\bvenv[_ ]active\s*[:=]\s*(?:false|no)\b|sys\.prefix\s*==\s*sys\.base_prefix\s*[:=]\s*True\b|wrong interpreter|interpreter mismatch|가상\s*환경.*(?:비활성|활성화되지)|인터프리터.*(?:불일치|다릅니다)/i);
      const prefixes = {};
      for (const line of observationLines) {
        const match = line.quote.match(/^\s*(sys\.(?:base_)?prefix)\s*[:=]\s*["']?(.*?)["']?\s*$/);
        if (match) prefixes[match[1]] = { value: match[2].replace(/[\\/]+$/, '').toLowerCase(), evidence: line };
      }
      if (prefixes['sys.prefix'] && prefixes['sys.base_prefix']) {
        const target = prefixes['sys.prefix'].value === prefixes['sys.base_prefix'].value ? venvNegative : venvPositive;
        target.push(prefixes['sys.prefix'].evidence, prefixes['sys.base_prefix'].evidence);
      }
      let status = 'check', reason = '가상환경이 현재 Python에 적용됐는지 아직 확인하지 못했습니다. 활성화 후 같은 터미널에서 확인하세요.';
      if (venvPositive.length && venvNegative.length) {
        reason = '활성화와 비활성화 근거가 함께 있습니다. 현재 인터프리터 출력만 다시 입력하세요.';
        warnings.push('가상환경 로그에 상충하는 상태가 있습니다.');
      } else if (venvNegative.length || (env.venvActive === 'no' && !venvPositive.length)) {
        status = 'blocked'; reason = '현재 인터프리터에 가상환경이 활성화되지 않았거나 기대한 인터프리터와 다릅니다. 환경을 활성화하고 Python 경로를 확인하세요.';
        if (env.venvActive === 'yes') warnings.push('가상환경 활성화 선택과 로그가 다릅니다. 현재 인터프리터 확인 결과를 우선합니다.');
      } else if (env.venvActive === 'no' && venvPositive.length) {
        reason = '비활성화로 선택했지만 활성화 출력이 있습니다. 현재 상태에 맞게 입력을 수정해 주세요.';
        warnings.push('가상환경 수동 선택과 출력이 충돌합니다.');
      } else if (venvPositive.length || env.venvActive === 'yes') {
        status = 'ready'; reason = venvPositive.length ? '입력된 인터프리터 검사에서 가상환경 활성화를 확인했습니다.' : '사용자가 확인한 가상환경 활성화 상태를 근거로 합니다.';
      }
      const commands = ["python -c \"import sys; print('venv_active:', sys.prefix != sys.base_prefix); print(sys.executable)\""];
      if (env.os === 'windows') commands.unshift('.\\.venv\\Scripts\\Activate.ps1');
      else if (env.os === 'macos' || env.os === 'linux') commands.unshift('source .venv/bin/activate');
      makeStep('venv', '가상환경과 인터프리터', status, reason, [...groups.venv, ...venvPositive, ...venvNegative, ...envEvidence('가상환경 활성화', env.venvActive)], commands, ['python']);
    }

    // 3. 패키지 설치 근거와 실제 import/실행 결과를 분리한다.
    const packageInfo = packageRequirements([...groups.packages, ...groups.verify], observationLines);
    const packages = packageInfo.requirements;
    const installed = installedPackageMap(env, observationLines);
    const missingModules = matching(observationLines, /ModuleNotFoundError|No module named\s+['"]/i);
    if (groups.packages.length || packages.length || missingModules.length) {
      const missing = packages.filter(requirement => !installed.has(requirement.name));
      const versionFailures = packages.filter(requirement => requirement.version && installed.get(requirement.name)?.version && !satisfies(installed.get(requirement.name).version, requirement.operator, requirement.version));
      const unknownVersions = packages.filter(requirement => requirement.version && installed.has(requirement.name) && !installed.get(requirement.name).version);
      let status = 'check', reason = '안내문에 필요한 패키지의 설치 결과를 확인해 주세요. 설치 패키지 목록 또는 pip list 출력을 넣을 수 있습니다.';
      if (missingModules.length) {
        status = 'blocked'; reason = '현재 Python에서 필요한 모듈을 찾지 못했습니다. 같은 인터프리터에 패키지가 설치됐는지 확인하세요. 프로젝트 내부 모듈이면 경로·파일명 확인이 먼저입니다.';
        if (packages.some(item => installed.has(item.name))) warnings.push('설치 목록에 있는 패키지도 현재 인터프리터에서 import에 실패할 수 있습니다. 패키지 목록과 인터프리터가 같은 환경인지 확인하세요.');
      } else if (versionFailures.length) {
        status = 'blocked'; reason = `설치된 ${versionFailures.map(item => item.name).join(', ')} 버전이 안내문의 조건과 다릅니다.`;
      } else if (packageInfo.opaque) {
        reason = 'requirements 파일·URL·복합 설치 명령은 이름만으로 검증할 수 없습니다. 실제 요구 패키지와 버전 목록을 확인해 입력하세요.';
        warnings.push('복합 패키지 설치 조건 일부는 자동으로 해석하지 않았습니다.');
      } else if (unknownVersions.length) {
        reason = `${unknownVersions.map(item => item.name).join(', ')}의 설치 버전이 없어 안내문의 버전 조건을 비교할 수 없습니다.`;
      } else if (packages.length && !missing.length) {
        status = 'ready'; reason = `${packages.map(item => item.name).join(', ')}의 설치 정보를 확인했습니다. 설치 사실과 import·프로그램 실행 성공은 별도로 확인합니다.`;
      } else if (missing.length) {
        reason = `${missing.map(item => item.name).join(', ')}의 설치 근거가 없습니다. 아직 미설치라고 단정하지 않고 확인을 요청합니다.`;
      }
      const safeNames = packages.filter(item => SAFE_PACKAGE.test(item.name) && item.evidence.some(evidence => evidence.source === 'guide'))
        .map(item => `"${item.name}${item.version ? `${item.operator}${item.version}` : ''}"`);
      const commands = ['python -m pip list'];
      if (safeNames.length && !packageInfo.opaque) commands.push(`python -m pip install ${unique(safeNames).join(' ')}`);
      makeStep('packages', '필수 패키지 준비', status, reason, [...groups.packages, ...packages.flatMap(item => item.evidence), ...missingModules, ...packages.flatMap(item => installed.has(item.name) ? [installed.get(item.name).evidence] : [])], commands, [groups.venv.length ? 'venv' : 'python']);
    }

    if (groups.verify.length) {
      const failures = matching(observationLines, /ModuleNotFoundError|ImportError|SyntaxError|Traceback \(most recent call last\)|(?:FileNotFoundError|PermissionError|RuntimeError|ValueError|TypeError):/i);
      const expectedImports = unique(importedModules(groups.verify).map(item => item.module));
      const checkedImports = importSuccesses(observationLines);
      const verifiedNames = new Set(checkedImports.flatMap(item => item.modules));
      const missingImports = expectedImports.filter(module => !verifiedNames.has(module));
      const importChecks = checkedImports.map(item => item.evidence);
      const applicationChecks = matching(observationLines, /\bAPP_OK\b|\bRUN_OK\b|프로그램\s*실행\s*성공|Process finished with exit code 0/i);
      const hasApplication = groups.verify.some(line => /\bpython3?\s+[^\s]+\.py|프로그램.*실행|테스트\s*실행/.test(line.quote));
      const positives = hasApplication ? applicationChecks : importChecks;
      let status = 'check', reason = hasApplication ? '패키지 설치 정보만으로 프로그램 실행 성공을 알 수 없습니다. 실제 프로그램 실행 결과를 확인해 입력하세요.' : '패키지 설치 정보만으로 import 성공을 알 수 없습니다. 실제 import 검사 결과를 확인해 입력하세요.';
      if (failures.length && positives.length) {
        reason = '실행 오류와 성공 결과가 함께 있습니다. 현재 실행 결과만 남겨 다시 검사하세요.';
        warnings.push('실행 로그에 성공과 오류가 함께 있어 해결 완료를 확정하지 않았습니다.');
      } else if (failures.length) {
        status = 'blocked'; reason = '현재 로그에 Python 실행 오류가 있습니다. 표시된 오류를 해결한 뒤 같은 명령으로 다시 확인하세요.';
      } else if (positives.length && (hasApplication || (expectedImports.length && !missingImports.length))) {
        status = 'ready'; reason = hasApplication ? '입력된 현재 실행 결과에 정상 종료 근거가 있습니다. 다른 입력·전체 기능까지 검증한 것은 아닙니다.' : '입력된 현재 로그에 import 검사 성공 근거가 있습니다.';
      } else if (!hasApplication && missingImports.length) {
        reason = `${missingImports.join(', ')}의 import 성공 근거가 없습니다. 아래 검사 명령의 실제 출력으로 각 모듈을 확인하세요.`;
      }
      const commands = !hasApplication && expectedImports.length && expectedImports.length <= 20
        ? [`python -c "import ${expectedImports.join(', ')}; print('IMPORT_OK ${expectedImports.join(' ')}')"`]
        : [];
      makeStep('verify', '실제 import 및 실행 확인', status, reason, [...groups.verify, ...failures, ...positives], commands, [steps.some(step => step.id === 'packages') ? 'packages' : groups.venv.length ? 'venv' : 'python']);
    }
    for (const line of groups.manual.slice(0, 8)) {
      makeStep(`manual-${line.location}`, cleanTitle(line.quote), 'check', '이 단계는 현재 자동 판정 범위에 포함되지 않습니다. 안내문과 실제 작업 결과를 직접 비교해 확인하세요.', [line]);
    }
    if (groups.manual.length) warnings.push('자동 판정 범위 밖의 단계는 수동 확인 항목으로 남겼습니다.');
  }
  if (screen.trim()) warnings.push('화면 근거는 제공된 이미지 해석 텍스트입니다. 작은 글자·잘린 화면은 원본과 대조해 주세요.');
  if (!log.trim() && !screen.trim() && recognized) warnings.push('현재 화면·로그가 없어 수동으로 입력한 환경 정보만 이용했습니다.');
  const counts = { ready: 0, check: 0, blocked: 0 };
  for (const step of steps) counts[step.status]++;
  const first = steps.find(step => step.status === 'blocked') || steps.find(step => step.status === 'check');
  const summary = counts.blocked ? `${steps.length}개 단계 중 ${counts.blocked}개에서 문제 또는 선행 단계의 막힘을 발견했습니다.` : counts.check ? `${counts.ready}개 단계는 진행 가능하고, ${counts.check}개 단계는 추가 근거가 필요합니다.` : `입력된 근거 기준으로 ${counts.ready}개 단계가 준비됐습니다.`;
  return {
    title: 'Python 개발 환경 점검', summary, steps, counts,
    nextAction: first ? `${first.title}: ${first.reason}` : '안내문 범위의 확인이 끝났습니다. 환경이나 오류가 바뀌면 새 로그로 다시 검사하세요.',
    mode: 'rules', warnings: unique(warnings)
  };
}

/** 동일 단계 ID끼리 비교하므로 입력 문구나 시간에 영향을 받지 않는다. */
export function compareResults(previous, current) {
  if (!previous?.steps || !current?.steps) return [];
  const before = new Map(previous.steps.map(step => [step.id, step]));
  return current.steps.filter(step => before.has(step.id) && before.get(step.id).status !== step.status)
    .map(step => ({ id: step.id, title: step.title, from: before.get(step.id).status, to: step.status }));
}

const DEMO_GUIDE = `Python 데이터 분석 실습 설치 안내\n1. Python 3.10 이상을 설치하고 python --version으로 확인합니다.\n2. python -m venv .venv 로 가상환경을 만든 뒤 활성화합니다.\n3. python -m pip install pandas numpy 로 패키지를 설치합니다.\n4. import pandas, numpy 로 import 실행 확인을 합니다.`;
const BASE_ENV = { os: 'windows', pythonVersion: '3.11.9', pythonInstalled: 'yes', venvActive: 'yes', packages: 'pandas==2.2.3, numpy==2.1.3' };
const FIXED = { guideText: DEMO_GUIDE, logText: 'Python 3.11.9\nvenv_active: true\npandas 2.2.3\nnumpy 2.1.3\nIMPORT_OK pandas numpy', environment: { ...BASE_ENV }, observations: '' };
export const DEMOS = [
  {
    id: 'python-missing', title: 'Python 명령을 찾을 수 없어요', description: 'Python 미설치 또는 PATH 문제 · 시연 데이터',
    input: { guideText: DEMO_GUIDE, logText: "'python' is not recognized as an internal or external command,\noperable program or batch file.", environment: { os: 'windows', pythonVersion: '', pythonInstalled: 'unknown', venvActive: 'unknown', packages: '' }, observations: '' },
    fixedInput: { ...FIXED, environment: { ...BASE_ENV } }
  },
  {
    id: 'venv-inactive', title: '가상환경을 켰는데도 안 돼요', description: '가상환경 미활성화 · 시연 데이터',
    input: { guideText: DEMO_GUIDE, logText: 'Python 3.11.9\nvenv_active: false\nC:\\Python311\\python.exe', environment: { ...BASE_ENV, venvActive: 'unknown', packages: '' }, observations: '' },
    fixedInput: { ...FIXED, environment: { ...BASE_ENV } }
  },
  {
    id: 'package-missing', title: 'pandas 모듈이 없다고 나와요', description: '패키지 누락 또는 인터프리터 불일치 · 시연 데이터',
    input: { guideText: DEMO_GUIDE, logText: "Python 3.11.9\nvenv_active: true\nTraceback (most recent call last):\n  File \"main.py\", line 1, in <module>\n    import pandas\nModuleNotFoundError: No module named 'pandas'", environment: { ...BASE_ENV, packages: 'numpy==2.1.3' }, observations: '' },
    fixedInput: { ...FIXED, environment: { ...BASE_ENV } }
  }
];

export { STATUS_TEXT };

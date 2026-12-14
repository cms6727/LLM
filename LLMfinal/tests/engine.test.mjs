import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, compareResults, DEMOS } from '../dist/engine.js';

const status = (result, id) => result.steps.find(step => step.id === id)?.status;
const minimal = (overrides = {}) => ({ guideText: '1. Python 3.10 이상 설치', logText: '', environment: {}, ...overrides });

test('안내문 없이 로그만 있을 때 절차를 임의 생성하지 않는다', () => {
  const result = analyze({ logText: 'Python 3.11.9\nIMPORT_OK' });
  assert.equal(result.steps[0].id, 'guide-required');
  assert.equal(result.counts.ready, 0);
});

test('지원하지 않는 안내문을 성공으로 판정하지 않는다', () => {
  const result = analyze({ guideText: '1. 프린터 드라이버 설치\n2. 프린터 연결' });
  assert.equal(result.steps[0].id, 'unsupported-guide');
  assert.equal(result.counts.check, 1);
});

test('Python 3.9는 3.10 이상의 조건을 만족하지 않는다', () => {
  assert.equal(status(analyze(minimal({ logText: 'Python 3.9.20' })), 'python'), 'blocked');
  assert.equal(status(analyze(minimal({ logText: 'Python 3.11.9' })), 'python'), 'ready');
});

test('버전 미입력 상태에서 설치 체크만으로 버전 조건을 통과시키지 않는다', () => {
  assert.equal(status(analyze(minimal({ environment: { pythonInstalled: 'yes' } })), 'python'), 'check');
});

test('Python 3.11 정확한 계열 조건은 3.12와 구별한다', () => {
  const result = analyze({ guideText: 'Python 3.11 설치', logText: 'Python 3.12.0' });
  assert.equal(status(result, 'python'), 'blocked');
});

test('Windows 명령 미인식과 후속 단계 막힘을 검출한다', () => {
  const result = analyze(DEMOS[0].input);
  assert.equal(status(result, 'python'), 'blocked');
  assert.equal(status(result, 'venv'), 'blocked');
  assert.equal(status(result, 'packages'), 'blocked');
  assert.match(result.steps[1].reason, /선행 단계/);
});

test('설치되었다는 수동 입력과 실행 실패 로그 충돌을 알려준다', () => {
  const result = analyze(minimal({ logText: 'Python was not found', environment: { pythonInstalled: 'yes', pythonVersion: '3.11' } }));
  assert.equal(status(result, 'python'), 'blocked');
  assert.ok(result.warnings.some(warning => /수동/.test(warning)));
});

test('같은 로그에 성공과 실패가 섞이면 최신 상태를 단정하지 않는다', () => {
  const result = analyze(minimal({ logText: "'python' is not recognized\nPython 3.11.9" }));
  assert.equal(status(result, 'python'), 'check');
});

test('수동 Python 버전과 로그의 버전이 다르면 확인을 요청한다', () => {
  const result = analyze(minimal({ logText: 'Python 3.11.9', environment: { pythonVersion: '3.10.1' } }));
  assert.equal(status(result, 'python'), 'check');
});

test('서로 다른 Python 버전 출력이 있으면 마지막 것을 임의 채택하지 않는다', () => {
  const result = analyze(minimal({ logText: 'Python 3.9.20\nPython 3.11.9' }));
  assert.equal(status(result, 'python'), 'check');
  assert.ok(result.warnings.some(warning => /서로 다른 Python 버전/.test(warning)));
});

test('가상환경 미활성화와 sys.prefix 일치 검출', () => {
  assert.equal(status(analyze(DEMOS[1].input), 'venv'), 'blocked');
  const result = analyze({ ...DEMOS[1].input, logText: 'Python 3.11.9\nsys.prefix=C:\\Python311\nsys.base_prefix=C:\\Python311' });
  assert.equal(status(result, 'venv'), 'blocked');
});

test('프롬프트의 .venv 문자만으로 인터프리터를 검증하지 않는다', () => {
  const result = analyze({ ...DEMOS[1].input, logText: 'Python 3.11.9\n(.venv) PS C:\\project>' });
  assert.equal(status(result, 'venv'), 'check');
});

test('ModuleNotFoundError를 패키지 문제로 연결한다', () => {
  const result = analyze(DEMOS[2].input);
  assert.equal(status(result, 'python'), 'ready');
  assert.equal(status(result, 'venv'), 'ready');
  assert.equal(status(result, 'packages'), 'blocked');
  assert.equal(status(result, 'verify'), 'blocked');
});

test('pip 설치 성공만으로 import 성공을 선언하지 않는다', () => {
  const input = structuredClone(DEMOS[2].fixedInput);
  input.logText = 'Python 3.11.9\nvenv_active: true\nSuccessfully installed pandas-2.2.3 numpy-2.1.3';
  const result = analyze(input);
  assert.equal(status(result, 'packages'), 'ready');
  assert.equal(status(result, 'verify'), 'check');
});

test('패키지 목록에 없으면 미설치를 단정하지 않고 근거를 요청한다', () => {
  const input = structuredClone(DEMOS[2].fixedInput);
  input.logText = 'Python 3.11.9\nvenv_active: true';
  input.environment.packages = '';
  assert.equal(status(analyze(input), 'packages'), 'check');
});

test('패키지 버전 조건을 확인하며 모르는 버전은 통과시키지 않는다', () => {
  const input = { guideText: 'Python 설치\npip install pandas>=2.0', logText: 'Python 3.11.9', environment: { packages: 'pandas==1.5.3' } };
  assert.equal(status(analyze(input), 'packages'), 'blocked');
  input.environment.packages = 'pandas';
  assert.equal(status(analyze(input), 'packages'), 'check');
  input.environment.packages = 'pandas==2.2.3';
  assert.equal(status(analyze(input), 'packages'), 'ready');
});

test('제안하는 pip 명령은 안내문의 버전 조건을 보존하고 셸 해석을 막도록 인용한다', () => {
  const result = analyze({ guideText: 'Python 설치\npip install pandas>=2.0 numpy==2.1.3', logText: 'Python 3.11.9' });
  const commands = result.steps.find(step => step.id === 'packages').commands;
  assert.ok(commands.includes('python -m pip install "pandas>=2.0" "numpy==2.1.3"'));
});

test('import 전용 안내문의 쉼표와 별칭에서 모든 모듈을 추출한다', () => {
  const result = analyze({ guideText: 'import pandas as pd, numpy as np', logText: 'Python 3.11.9', environment: { packages: 'pandas==2.2.3' } });
  assert.equal(status(result, 'packages'), 'check');
  assert.match(result.steps.find(step => step.id === 'packages').reason, /numpy/);
  assert.deepEqual(result.steps.find(step => step.id === 'verify').commands, ["python -c \"import pandas, numpy; print('IMPORT_OK pandas numpy')\""]);
});

test('일부 모듈이나 이름 없는 IMPORT_OK는 전체 import 성공 근거가 아니다', () => {
  for (const marker of ['IMPORT_OK', 'IMPORT_OK pandas', 'IMPORT_OK scipy']) {
    const result = analyze({ guideText: 'import pandas, numpy', logText: `Python 3.11.9\n${marker}`, environment: { packages: 'pandas, numpy' } });
    assert.equal(status(result, 'verify'), 'check', marker);
  }
});

test('각 모듈이 명시된 성공 출력 또는 직접 검사 출력으로 import를 검증한다', () => {
  for (const marker of ['IMPORT_OK pandas numpy', 'IMPORT_OK pandas\nIMPORT_OK numpy', 'import pandas, numpy: OK']) {
    const result = analyze({ guideText: 'import pandas, numpy', logText: `Python 3.11.9\n${marker}`, environment: { packages: 'pandas, numpy' } });
    assert.equal(status(result, 'verify'), 'ready', marker);
  }
});

test('검사 명령의 메아리를 실제 성공 출력으로 오인하지 않는다', () => {
  const result = analyze({ guideText: 'import pandas, numpy', logText: 'Python 3.11.9\npython -c "import pandas, numpy; print(\'IMPORT_OK pandas numpy\')"', environment: { packages: 'pandas, numpy' } });
  assert.equal(status(result, 'verify'), 'check');
});

test('from 구문은 클래스나 함수 대신 출처 모듈을 검증한다', () => {
  const result = analyze({ guideText: 'from pandas import DataFrame', logText: 'Python 3.11.9\nIMPORT_OK pandas', environment: { packages: 'pandas' } });
  assert.equal(status(result, 'packages'), 'ready');
  assert.equal(status(result, 'verify'), 'ready');
  assert.deepEqual(result.steps.find(step => step.id === 'verify').commands, ["python -c \"import pandas; print('IMPORT_OK pandas')\""]);
});

test('requirements 파일을 읽지 않은 상태에서 요구 패키지를 충족했다고 하지 않는다', () => {
  const result = analyze({ guideText: 'Python 설치\npython -m pip install -r requirements.txt', logText: 'Python 3.11.9', environment: { packages: 'pandas==2.2.3' } });
  assert.equal(status(result, 'packages'), 'check');
});

test('설치 명령 뒤의 한국어 설명과 인라인 코드 경계를 패키지 이름으로 읽지 않는다', () => {
  for (const command of ['pip install pandas numpy 로 필요한 패키지를 설치합니다.', '`pip install pandas numpy` 명령을 실행합니다.']) {
    const result = analyze({ guideText: `Python 설치\n${command}`, logText: 'Python 3.11.9', environment: { packages: 'pandas==2.2.3, numpy==2.1.3' } });
    assert.equal(status(result, 'packages'), 'ready');
  }
});

test('문서 속 셸 구문은 제안 명령으로 복사하지 않는다', () => {
  const result = analyze({ guideText: 'Python 설치\npip install pandas; rm -rf /', logText: 'Python 3.11.9' });
  const commands = result.steps.flatMap(step => step.commands).join('\n');
  assert.doesNotMatch(commands, /rm|;|\$\(/);
  assert.equal(status(result, 'packages'), 'check');
});

test('VLM 화면 텍스트 근거는 로그와 구분해서 출처를 보존한다', () => {
  const result = analyze(minimal({ observations: 'Python was not found' }));
  assert.equal(status(result, 'python'), 'blocked');
  assert.ok(result.steps[0].evidence.some(item => item.source === 'screen' && item.quote === 'Python was not found'));
});

test('모든 데모는 오류를 발견하고 수정 데이터에서 준비 상태가 된다', () => {
  for (const demo of DEMOS) {
    const before = analyze(demo.input), after = analyze(demo.fixedInput);
    assert.ok(before.counts.blocked > 0, demo.id);
    assert.equal(after.counts.blocked, 0, demo.id);
    assert.equal(after.counts.check, 0, demo.id);
    assert.equal(after.counts.ready, after.steps.length, demo.id);
    const diff = compareResults(before, after);
    assert.ok(diff.length > 0);
    assert.ok(diff.every(item => item.to === 'ready'));
  }
});

test('동일 결과 재검사에는 허구의 변화가 생기지 않는다', () => {
  const result = analyze(DEMOS[0].input);
  assert.deepEqual(compareResults(result, result), []);
  assert.deepEqual(compareResults(null, result), []);
});

test('사용자 입력 원본은 변경하지 않는다', () => {
  const input = structuredClone(DEMOS[1].input), before = JSON.stringify(input);
  analyze(input);
  assert.equal(JSON.stringify(input), before);
});

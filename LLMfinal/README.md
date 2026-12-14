# InstructionGap

추민성 · AI빅데이터학과 · 20221281

Python 설치 안내문과 현재 실행 결과를 비교하고, 막히는 단계와 확인할 문서 근거를 보여주는 수업 프로젝트입니다.

예를 들어 수업 PPT에 `pip install pandas`가 있고 노트북에 `ModuleNotFoundError`가 뜨면, 설치 조건을 어느 슬라이드에서 가져왔는지 확인하고 실행 로그와 비교할 수 있습니다. 환경을 수정한 뒤 새 로그를 넣어 같은 조건을 다시 검사합니다.

## 직접 구현한 부분과 외부 기술의 구분

**단계별 판정은 프로젝트에서 작성한 규칙이 담당합니다.** 웹에서는 별도로 학습한 분류기가 오류 유형을 제안합니다. BERT는 비교 실험에만 썼고, Qwen은 개인 PC에서 캡처를 읽거나 설명을 만들 때만 사용합니다.

| 기능 | 이 프로젝트에서 구현한 부분 | 기존 기술·자료 활용 |
|---|---|---|
| 실습 조건 추출 | PPTX·PY·IPYNB에서 설치 명령과 버전 등을 찾아 슬라이드·셀·행 번호를 표시하고 사용자가 선택한 조건만 반영합니다. [추출 코드](dist/course-inputs.js) | 텍스트 패턴을 사용합니다. 별도 PDF 입력은 [PDF.js](dist/vendor/pdfjs/LICENSE)로 읽습니다. |
| 검사와 재검증 | 안내문과 실행 로그를 단계별로 비교하고 수정 전후의 결과를 보여 줍니다. [판정 규칙](dist/engine.js) · [화면 처리](dist/app.js) | 모델 호출 없이 동작합니다. |
| 오류 분류 | 합성 데이터 생성과 분할, 분류기 학습·평가, 학습한 가중치를 읽는 [브라우저 추론 코드](dist/classifier.js)를 구현했습니다. | scikit-learn의 TF-IDF와 로지스틱 회귀를 사용했습니다. |
| 문서 검색과 설명 | 공식 문서 요약 8개를 검색해 출처를 표시하고, 검색 결과를 설명에 활용하도록 연결했습니다. [검색 코드와 원문 링크](dist/knowledge.js) · [설명 생성과 검사](scripts/rag-core.mjs) | 기존 BM25 검색 방식을 적용하고 설명 생성에는 공개 Qwen을 사용합니다. |
| 캡처 판독 | [로컬 모델 호출](scripts/selfhost-core.mjs)과 [판독 결과 확인 화면](dist/app.js#L407-L415)을 연결했습니다. | 이미지 속 글자를 읽는 기능은 Qwen이 제공합니다. |

코드 구현과 합성 문장·정답 작성에 생성형 AI의 도움을 받았습니다. 위 표의 구현 범위는 이 과제를 위해 작성하고 통합한 기능을 뜻합니다.

## 모델별 학습 범위

| 구분 | 모델과 작업 | 실제 사용 위치 |
|---|---|---|
| 새로 학습 | **TF-IDF + 로지스틱 회귀** · 학습 문장에서 3~5글자 단위의 특징을 뽑고 여섯 가지 오류 유형을 구분하도록 분류기 계수를 학습했습니다. | 웹에서 [저장한 가중치](dist/trained/classifier.json)로 오류 유형을 제안합니다. |
| 공개 모델 추가 학습 | **[Google 2층 BERT](https://huggingface.co/google/bert_uncased_L-2_H-128_A-2)** · 사전학습된 모델에 분류층을 붙이고 같은 과제로 전체 가중치를 12에포크 동안 조정했습니다. [학습 코드](training/train.py) · [저장한 모델](training/artifacts/finetuned-bert) · [라이선스](training/artifacts/base-model/LICENSE.txt) | Python 비교 실험에서만 사용합니다. |
| 공개 모델 그대로 사용 | **Qwen3-VL** · Ollama로 `qwen3-vl:4b-instruct`를 내려받아 실행합니다. 가중치를 변경하지 않았습니다. | PC 시연에서 캡처 판독과 검색 근거 기반 설명을 담당합니다. |

### 웹에서 TF-IDF를 쓰는 이유

합성 시험 문장 88건에서 TF-IDF 방식이 가장 많은 오류 유형을 맞혔고, 브라우저에서도 별도 모델 서버 없이 실행할 수 있었습니다.

| 오류 분류 방식 | 정답 수 | 정확도 | Macro F1 |
|---|---:|---:|---:|
| 고정 규칙 비교용 분류기 | 48/88 | 54.5% | 0.507 |
| TF-IDF + 로지스틱 회귀 | 64/88 | 72.7% | 0.682 |
| 추가 학습한 BERT | 59/88 | 67.0% | 0.639 |

표의 고정 규칙은 비교 실험용 오류 분류기입니다. 이 점수로 서비스의 단계별 판정 정확도나 실제 학생의 문제 해결률을 알 수는 없습니다. [평가 결과](training/artifacts/metrics.json) · [문장별 정답과 예측](training/artifacts/predictions.jsonl)

## 실행

Node.js 22 이상에서 저장소의 `LLMfinal` 폴더로 이동한 뒤 `node scripts/serve.mjs`를 실행합니다. 브라우저에서 http://127.0.0.1:8787 을 열고 pandas 예제로 검증한 다음 수정 예제로 재검증합니다. 기본 기능은 별도 패키지 설치 없이 실행됩니다. 자동 테스트는 `node --test tests/*.test.mjs`로 실행합니다.

[발표자료](presentation/InstructionGap.pptx)와 [40초 시연 영상](presentation/demo.mp4)을 함께 제공합니다. 영상의 실행 로그와 환경 정보는 시연용입니다. 수업 자료 원본 없이도 [조건 추출 테스트](tests/course-inputs.test.mjs)가 실습용 PPTX와 노트북을 메모리에서 생성해 검사합니다.

## 실험 재현

[데이터](training/dataset.jsonl)는 합성 문장 448건과 별도 확인 사례 11건입니다. CSV는 같은 자료입니다. [생성 코드](training/build_dataset.py), [학습 코드](training/train.py), [모델과 예측 기록](training/artifacts)을 포함합니다. Python 3.12 가상환경에서 다음 명령을 실행합니다.

```sh
python -m pip install -r training/requirements-lock.txt
python training/check_results.py
```

검증 스크립트는 데이터 해시를 확인하고 TF-IDF를 다시 학습한 뒤 저장된 BERT로 시험 88건을 분류합니다. 고정 규칙 점수는 저장된 예측으로 계산합니다. 전체 재학습은 [실험 안내](training/README.md)를 따르세요. 재학습 시 기존 결과를 덮어쓰므로 별도 사본을 권장합니다.

## PC에서 캡처 판독과 설명 생성 사용하기

Windows에서 캡처 판독과 생성 설명까지 사용하려면 먼저 PowerShell에서 `powershell -ExecutionPolicy Bypass -File scripts/setup-selfhost.ps1`을 실행한 뒤 아래 자체 모델 실행 파일을 사용합니다. Ollama 및 공개 Qwen3-VL 모델 다운로드에는 인터넷과 수 GB의 여유 공간이 필요합니다.

- 자체 모델 포함 PC 시연: `start-selfhost.cmd` → http://127.0.0.1:8793/index.html
- 로컬 생성 모델 없이 기본 검사: `start.cmd` → http://127.0.0.1:8787
- 공개 사이트: https://instructiongap.cms7623.chatgpt.site

모두 같은 통합 화면을 사용합니다. 공개 사이트에서는 텍스트 검사·오류 분류·문서 근거 검색을 제공합니다. 캡처 판독과 생성 설명은 자체 모델이 실행 중인 PC에서만 사용할 수 있습니다. OpenAI API 키 입력창은 제거했습니다.

## 수업 자료로 검사하기

`수업 자료에서 실습 조건 찾기`에서 같은 실습의 PPTX와 `.py` 또는 `.ipynb`를 함께 선택합니다. 추출한 설치 패키지, Python 버전, import 등의 후보에는 슬라이드·셀·행 출처가 표시됩니다. 적용할 조건을 선택하고 `선택한 조건을 안내문에 추가`를 누른 뒤 현재 실행 결과로 검사합니다. 기존 안내문은 유지됩니다.

자료는 브라우저 안에서 읽으며 파일 속 코드를 실행하지 않습니다. 주석 속 설치 예시와 import로 추정한 패키지는 기본 선택하지 않습니다. PPT의 개념 설명만으로 조건을 만들지 않으며 이미지 속 코드, 과제 정답·채점, 모든 라이브러리 이름의 자동 매핑은 지원하지 않습니다. PPT에 명시적 명령이 없으면 같은 수업의 실습 코드가 조건을 보완할 수 있습니다.

설치와 운영은 [SELFHOST.md](SELFHOST.md), 기존 학습 실험은 [training/README.md](training/README.md), 이번 검증·시연 내용은 [verification/upgrade/개선내용과시연순서.txt](verification/upgrade/개선내용과시연순서.txt)를 참고하세요.

## 검증

`node --test tests/*.test.mjs`로 테스트합니다. `node scripts/evaluate-retrieval.mjs`는 개발자 작성 검색 사례 점검입니다. 실제 학생의 효과나 독립적인 정확도 평가를 대체하지 않습니다. [익명 평가 화면](dist/evaluation.html)과 [집계 도구](scripts/summarize-evaluation.mjs)를 구현했습니다. 사용자 평가 기록은 아직 수집되지 않았으며 가상의 결과를 제공하지 않습니다.

## 데이터와 한계

입력과 결과는 브라우저 세션에 보관됩니다. 자체 모델 요청은 PC 안에서 처리하며 업로드를 자동 파일 저장하지 않습니다. 사용자가 결과를 내보내면 입력 로그가 포함될 수 있습니다. 문서 원문 링크를 열 때는 해당 외부 사이트로 이동합니다.

판독·생성 설명은 틀릴 수 있습니다. 원문 출처와 현재 실행 환경을 함께 확인하세요. 본 서비스는 PC의 설치 상태를 직접 조사하거나 명령을 자동 실행하지 않습니다. RAG의 표현 검사 역시 일반적인 환각 검출기가 아닙니다.

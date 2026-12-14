# 오류 분류 학습 실험

이 폴더는 2026-11-30에 실행한 첫 학습 실험입니다. 실제 학생 데이터가 아니라 출처를 표시한 합성 자료와 통제 실행 로그를 사용했습니다. `dataset.csv`와 `dataset.jsonl`은 같은 원시 데이터입니다. `dataset_manifest.json`에 분할과 한계, SHA-256이 있습니다.

## 학습한 부분과 가져온 부분

- **TF-IDF + 로지스틱 회귀**는 scikit-learn으로 학습했습니다. 학습 데이터에서 어휘와 IDF, 분류기 계수를 구하고 검증 세트의 Macro F1으로 C를 선택했습니다. [학습 코드](train.py)에서 내보낸 [가중치](artifacts/classifier.json)를 [웹 분류기](../dist/classifier.js)에서 사용합니다.
- **BERT**는 Google이 사전학습한 모델과 토크나이저를 가져왔습니다. 여섯 종류의 오류를 구분하도록 분류층과 본체를 함께 학습했습니다. [실험 기록](artifacts/metrics.json)의 `selected_epoch`는 12이며, 학습 전후 단어 임베딩 가중치 차이의 L2 노름은 약 0.492입니다. [저장 모델](artifacts/finetuned-bert)은 비교 실험용입니다.
- **Qwen3-VL**은 이 학습 실험에 포함되지 않습니다. [PC 시연](../SELFHOST.md)에서 공개 모델을 그대로 실행합니다.

## 저장 결과 확인

`LLMfinal` 폴더에서 Python 3.12 가상환경을 활성화한 뒤 실행합니다.

```sh
python -m pip install -r training/requirements-lock.txt
python training/check_results.py
```

## 전체 재학습

아래 명령은 기존 데이터와 학습 결과를 덮어쓰므로 별도 사본에서 실행하는 것을 권장합니다.

```text
python training/build_dataset.py
python training/train.py
python training/verify_export.py
python training/predict_bert.py "ModuleNotFoundError: No module named 'pandas'"
```

처음 학습에는 공개 기반 모델 다운로드를 위한 인터넷이 필요합니다. `predict_bert.py`는 저장된 모델을 로컬에서 불러옵니다. 학습 설정은 12 epoch, 배치 16, 학습률 0.00005, 길이 128, seed 42입니다. 이 실험에서는 CPU용 PyTorch를 설치했으므로 CPU로 실행했습니다.

## 파일

- `build_dataset.py`: 직접 작성한 문장 틀과 안전한 Python 실행 예제로 자료 생성
- `train.py`: 분할 검증, TF-IDF 학습, BERT 추가 학습, 모델 비교
- `artifacts/finetuned-bert`: 실제 추가 학습 가중치와 토크나이저. 이 GitHub 제출 폴더에 포함
- `artifacts/classifier.json`: 사이트에서 실행하는 TF-IDF 모델 가중치
- `artifacts/metrics.json`: 학습 곡선, 설정, 평가표, 가중치 변화량
- `artifacts/predictions.jsonl`: 각 평가 자료의 정답과 세 방식의 예측. 실패 사례도 포함
- `requirements-lock.txt`: 실행에 사용한 패키지 버전

## 분할과 평가

문장 틀 60개를 먼저 고정하고, 각 오류 종류의 6개 틀은 학습, 2개는 검증, 2개는 시험으로 분리했습니다. 동일 틀의 패키지 이름 변형이 서로 다른 분할에 들어가지 않습니다. 완전히 같은 문장은 제거했습니다. 학습 272건, 검증 88건, 시험 88건이며, 이는 448명의 사용자나 448개의 독립적인 오류 상황이 아닙니다. 시험 자료의 독립적인 문장 틀은 12개뿐입니다.

추가 확인 자료 11건 중 10건은 짧은 코드에서 자연스럽게 발생한 오류이며, 권한 문제 1건은 `raise PermissionError`로 직접 발생시킨 예외입니다. 실제 운영체제의 접근 차단 재현이라고 주장하지 않습니다. 별도 확인 자료에는 여섯 종류 중 네 종류만 있으며, Macro F1은 해당 자료에 정답이 있는 종류들만 평균합니다. 데이터 구성이 다르므로 시험 점수와 직접 증감 비교하지 않습니다.

TF-IDF의 C와 BERT 체크포인트는 검증 점수로 선택했습니다. 고정 규칙 비교기는 이 실험의 여섯 종류를 출력하는 별도 기준이며, 기존 사이트의 단계별 환경 검사 엔진과 동일하지 않습니다. 사이트의 점수가 낮을 때 보류하는 기준은 고정 UI 정책으로, 확률 보정이나 성능 최적화가 검증된 기준은 아닙니다. 보고서의 점수는 보류 전 최상위 예측에 대한 평가입니다.

## 자료의 한계와 다음 실험

합성 자료와 정답은 AI의 도움으로 작성되었으며 독립적인 사람의 검토는 아직 없습니다. 영문 오류 메시지 중심이고, 한국어 설명·복합 오류·긴 로그의 성능은 확인하지 않았습니다. 최신 15,000자를 사용하며 BERT는 앞쪽 128토큰까지만 읽으므로 긴 스택 추적의 마지막 오류를 놓칠 수 있습니다. 사이트 결과는 해결 완료나 시스템 정상 판정이 아닙니다.

다음에는 실제 실습 오류를 사용자 동의와 개인정보 제거 후 수집하고, 두 사람이 라벨을 검토해야 합니다. 새 평가 자료는 학습에 쓰지 않고 고정합니다. 사용자 실험은 같은 난이도의 다른 문제를 도구 없이/도구와 함께 수행하고, 순서를 교차해 학습 효과를 줄입니다. 해결 시간, 올바른 다음 행동, 오안내, 사용자 의견을 기록합니다. 현재 실제 사용자 실험 결과는 없습니다.

## 출처와 라이선스

- 기반 모델: https://huggingface.co/google/bert_uncased_L-2_H-128_A-2 (Apache-2.0)
- Transformers 분류 학습 문서: https://huggingface.co/docs/transformers/tasks/sequence_classification
- TF-IDF: https://scikit-learn.org/stable/modules/generated/sklearn.feature_extraction.text.TfidfVectorizer.html
- Logistic Regression: https://scikit-learn.org/stable/modules/generated/sklearn.linear_model.LogisticRegression.html

[기반 모델 설명과 라이선스](artifacts/base-model)를 보관했습니다. 실험 기록의 `base_revision` 값이 `null`이어서 최초 다운로드한 기반 모델의 커밋은 확인할 수 없습니다. 저장된 추가 학습 모델은 기반 모델을 다시 다운로드하지 않고 검사할 수 있습니다.

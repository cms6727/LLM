"""Independent sklearn refit to produce Python reference scores for JS parity."""
import json
from pathlib import Path
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
ROOT=Path(__file__).resolve().parent
rows=[json.loads(x) for x in (ROOT/'dataset.jsonl').read_text(encoding='utf8').splitlines()]
m=json.loads((ROOT/'artifacts/classifier.json').read_text())
train=[r for r in rows if r['split']=='train'];v=TfidfVectorizer(analyzer='char',ngram_range=(3,5),max_features=8000,lowercase=True)
x=v.fit_transform([r['text'] for r in train]);lr=LogisticRegression(C=m['selected_C'],max_iter=1500,class_weight='balanced',random_state=42).fit(x,[m['labels'].index(r['label']) for r in train])
test=[r['text'] for r in rows if r['split'] in ['test','challenge']]+['\n\t ModuleNotFoundError: No module named pandas  \r\n','안녕하세요 오류 설명','🔎 SyntaxError: invalid syntax']
fixture=[{'text':t,'scores':p.tolist()} for t,p in zip(test,lr.predict_proba(v.transform(test)))]
(ROOT.parent/'tests/classifier-fixtures.json').write_text(json.dumps(fixture,ensure_ascii=False),encoding='utf8')
print(len(fixture),'reference cases')

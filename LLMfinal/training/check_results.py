"""Reproduce the test results from local files, without downloading a model."""
from pathlib import Path
import json, hashlib
import torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score

root = Path(__file__).resolve().parent
art = root / "artifacts"
data = (root / "dataset.jsonl").read_bytes()
manifest = json.loads((root / "dataset_manifest.json").read_text(encoding="utf8"))
assert hashlib.sha256(data).hexdigest() == manifest["sha256"]
rows = [json.loads(line) for line in data.splitlines()]
train, test = [[r for r in rows if r["split"] == part] for part in ("train", "test")]
assert len(train) == 272 and len(test) == 88
saved = {r["id"]: r for r in map(json.loads, (art / "predictions.jsonl").read_bytes().splitlines())}
texts = [r["text"] for r in test]
truth = [r["label"] for r in test]
vec = TfidfVectorizer(analyzer="char", ngram_range=(3,5), max_features=8000)
c = json.loads((art / "classifier.json").read_bytes())["selected_C"]
lr = LogisticRegression(C=c, max_iter=1500, class_weight="balanced", random_state=42)
lr.fit(vec.fit_transform([r["text"] for r in train]), [r["label"] for r in train])
tfidf = lr.predict(vec.transform(texts)).tolist()
torch.set_num_threads(4)
tok = AutoTokenizer.from_pretrained(art / "finetuned-bert", local_files_only=True)
model = AutoModelForSequenceClassification.from_pretrained(art / "finetuned-bert", local_files_only=True).eval()
with torch.no_grad():
    ids = model(**tok(texts, padding=True, truncation=True, max_length=128, return_tensors="pt")).logits.argmax(-1)
bert = [model.config.id2label[i] for i in ids.tolist()]
for name, pred in [("rule", None), ("tfidf", tfidf), ("bert", bert)]:
    reference = [saved[r["id"]][name + "_prediction"] for r in test]
    if pred is not None:
        assert pred == reference, name + " predictions differ"
    print(name, "accuracy=%.1f%%" % (100*accuracy_score(truth, reference)),
          "macro_F1=%.3f" % f1_score(truth, reference, average="macro"))

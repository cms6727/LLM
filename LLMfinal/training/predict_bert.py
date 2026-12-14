"""Offline inference using the actually fine-tuned checkpoint, not an API."""
import json,sys
from pathlib import Path
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer
path=Path(__file__).resolve().parent/'artifacts/finetuned-bert'
tokenizer=AutoTokenizer.from_pretrained(path,local_files_only=True)
model=AutoModelForSequenceClassification.from_pretrained(path,local_files_only=True)
model.eval()
text=' '.join(sys.argv[1:]) or sys.stdin.read()
if not text.strip():raise SystemExit('Pass an error log as an argument or on stdin.')
with torch.no_grad():
 logits=model(**tokenizer(text[-15000:],return_tensors='pt',truncation=True,max_length=128)).logits[0]
 scores=logits.softmax(-1)
print(json.dumps(sorted([{'label':model.config.id2label[i],'score':float(v)} for i,v in enumerate(scores)],key=lambda x:-x['score']),ensure_ascii=False,indent=2))

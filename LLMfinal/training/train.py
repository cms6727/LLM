"""Fit TF-IDF logistic regression and fine-tune pretrained two-layer BERT.
Validation selects C / checkpoint. Test and challenge are evaluated only after selection.
"""
import copy, hashlib, json, os, random, re, time
from pathlib import Path
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, confusion_matrix, classification_report
import torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification
ROOT=Path(__file__).resolve().parent
os.environ.setdefault('HF_HOME',str(ROOT.parent.parent/'tmp/hf-cache'))
MODEL='google/bert_uncased_L-2_H-128_A-2'
random.seed(42);np.random.seed(42);torch.manual_seed(42);torch.set_num_threads(4)
rows=[json.loads(x) for x in (ROOT/'dataset.jsonl').read_text(encoding='utf8').splitlines()]
labels=sorted(set(r['label'] for r in rows));sets={s:[r for r in rows if r['split']==s] for s in ['train','validation','test','challenge']}
for a in ['train','validation','test']:
 for b in ['train','validation','test']:
  if a!=b:assert not ({r['group'] for r in sets[a]} & {r['group'] for r in sets[b]})
texts=lambda s:[r['text'] for r in sets[s]]
y=lambda s:np.array([labels.index(r['label']) for r in sets[s]])
out=ROOT/'artifacts';out.mkdir(exist_ok=True)
def evaluate(pred,split):
 true=y(split)
 present=sorted(set(true.tolist()))
 return dict(accuracy=accuracy_score(true,pred),macro_f1=f1_score(true,pred,labels=present,average='macro',zero_division=0),macro_labels=[labels[i] for i in present],confusion_matrix=confusion_matrix(true,pred,labels=list(range(len(labels)))).tolist(),per_class=classification_report(true,pred,labels=list(range(len(labels))),target_names=labels,zero_division=0,output_dict=True))
def rule(text):
 # Fixed comparable six-way baseline, not the existing environment-verification engine.
 for label,pattern in [('dependency',r'ResolutionImpossible|No matching distribution|conflicting dependencies|different Python|incompatible|Failed building wheel|DLL load failed|cannot import name|satisfies the requirement'),('module_missing',r'No module named'),('syntax',r'SyntaxError|IndentationError|TabError'),('permission',r'PermissionError|Permission denied|Access is denied|Operation not permitted'),('command_not_found',r'command not found|not recognized|executable not found|/bin/sh:.*not found')]:
  if re.search(pattern,text,re.I):return labels.index(label)
 return labels.index('other')
vector=TfidfVectorizer(analyzer='char',ngram_range=(3,5),max_features=8000,lowercase=True)
X=vector.fit_transform(texts('train'));V=vector.transform(texts('validation'))
best=None;trials=[]
for c in [.3,1,3,10]:
 lr=LogisticRegression(C=c,max_iter=1500,class_weight='balanced',random_state=42).fit(X,y('train'))
 score=f1_score(y('validation'),lr.predict(V),average='macro');trials.append({'C':c,'validation_macro_f1':score})
 if best is None or score>best[0]:best=(score,lr,c)
lr=best[1]
export={'format':'char-tfidf-softmax-v1','labels':labels,'vocabulary':vector.vocabulary_,'idf':vector.idf_.tolist(),'weights':lr.coef_.tolist(),'bias':lr.intercept_.tolist(),'ngram_range':[3,5],'selected_C':best[2],'dataset_sha256':hashlib.sha256((ROOT/'dataset.jsonl').read_bytes()).hexdigest()}
(out/'classifier.json').write_text(json.dumps(export,separators=(',',':'),default=int),encoding='utf8')
report={'labels':labels,'dataset_sha256':export['dataset_sha256'],'split_counts':{s:len(rs) for s,rs in sets.items()},'tfidf_trials':trials,'results':{},'model':MODEL,'seed':42}
predictions=[]
for s in ['validation','test','challenge']:
 report['results'][s]={'rules':evaluate([rule(t) for t in texts(s)],s),'tfidf':evaluate(lr.predict(vector.transform(texts(s))),s)}
# Persist baseline before network download or training, so any failure is visible.
(out/'metrics.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print('TF-IDF test',report['results']['test']['tfidf']['macro_f1'],flush=True)
tokenizer=AutoTokenizer.from_pretrained(MODEL)
model=AutoModelForSequenceClassification.from_pretrained(MODEL,num_labels=len(labels),id2label=dict(enumerate(labels)),label2id={v:i for i,v in enumerate(labels)},use_safetensors=True)
report['base_revision']=getattr(model.config,'_commit_hash',None)
device='cuda' if torch.cuda.is_available() else 'cpu';model.to(device)
enc={s:tokenizer(texts(s),truncation=True,padding='max_length',max_length=128,return_tensors='pt') for s in sets}
def predict(s):
 model.eval();result=[]
 with torch.no_grad():
  for i in range(0,len(sets[s]),32):
   result.extend(model(**{k:v[i:i+32].to(device) for k,v in enc[s].items()}).logits.argmax(-1).cpu().tolist())
 return result
optimizer=torch.optim.AdamW(model.parameters(),lr=5e-5,weight_decay=.01)
history=[];bestscore=-1;beststate=None;start=time.time()
original=model.bert.embeddings.word_embeddings.weight.detach().cpu().clone()
for epoch in range(1,13):
 model.train();losses=[]
 for idx in torch.randperm(len(sets['train'])).split(16):
  batch={k:v[idx].to(device) for k,v in enc['train'].items()};batch['labels']=torch.tensor(y('train')[idx],device=device)
  optimizer.zero_grad();loss=model(**batch).loss;loss.backward();torch.nn.utils.clip_grad_norm_(model.parameters(),1);optimizer.step();losses.append(loss.item())
 score=f1_score(y('validation'),predict('validation'),labels=list(range(len(labels))),average='macro',zero_division=0)
 history.append({'epoch':epoch,'loss':float(np.mean(losses)),'validation_macro_f1':score})
 print(json.dumps(history[-1]),flush=True)
 if score>bestscore:bestscore=score;beststate=copy.deepcopy({k:v.detach().cpu() for k,v in model.state_dict().items()});report['selected_epoch']=epoch
model.load_state_dict(beststate);model.save_pretrained(out/'finetuned-bert',safe_serialization=True);tokenizer.save_pretrained(out/'finetuned-bert')
report['training']={'device':device,'epochs':12,'max_length':128,'batch_size':16,'learning_rate':5e-5,'seconds':time.time()-start,'trainable_parameters':sum(p.numel() for p in model.parameters() if p.requires_grad),'embedding_weight_delta_l2':float(torch.norm(model.bert.embeddings.word_embeddings.weight.detach().cpu()-original)), 'history':history}
for s in ['validation','test','challenge']:
 bp=predict(s);tp=lr.predict(vector.transform(texts(s)));report['results'][s]['bert']=evaluate(bp,s)
 for row,b,t in zip(sets[s],bp,tp):predictions.append({**row,'rule_prediction':labels[rule(row['text'])],'tfidf_prediction':labels[int(t)],'bert_prediction':labels[b]})
(out/'metrics.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
(out/'predictions.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in predictions),encoding='utf8')
print('TRAINING COMPLETE',json.dumps({k:{m:round(v['macro_f1'],4) for m,v in ms.items()} for k,ms in report['results'].items()}),flush=True)

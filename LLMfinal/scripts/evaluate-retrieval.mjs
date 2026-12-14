// Developer-authored acceptance cases. Not a held-out user benchmark.
import {retrieve} from '../dist/knowledge.js';import fs from 'node:fs/promises';
const cases=[
 ['ModuleNotFoundError: No module named numpy','module'],['No module named pandas','module'],['모듈을 찾지 못해요','module'],
 ['설치했는데 실행하면 안 돼요','pip'],['pip interpreter executable','pip'],['already installed but import fails','pip'],
 ['가상환경 활성화 여부','venv'],['sys.prefix base_prefix','venv'],['venv activate .venv','venv'],
 ['SyntaxError: invalid syntax','syntax'],['IndentationError: expected an indented block','syntax'],['문법 들여쓰기 콜론','syntax'],
 ['ResolutionImpossible','dependency'],['conflicting dependencies cannot install','dependency'],['패키지 의존성 버전 충돌','dependency'],
 ['PermissionError: [Errno 13] Permission denied','permission'],['WinError 5 Access is denied','permission'],['파일 권한 거부','permission'],
 ['python: command not found','python-command'],["python is not recognized as an internal or external command",'python-command'],['python 명령을 인식하지 못합니다','python-command'],
 ['Python version 3.9 요구 버전 이상','version'],['오늘 점심 메뉴 추천',null],['졸업 학점 알려줘',null],['',null]
];
const rows=cases.map(([query,expected])=>{const got=retrieve(query).map(d=>d.id);return {query,expected,retrieved:got,top1:expected?got[0]===expected:got.length===0,top3:expected?got.includes(expected):got.length===0};});
const report={date:'2026-12-04',kind:'developer-authored acceptance checks; not independent evaluation',count:rows.length,top1:rows.filter(r=>r.top1).length,top3:rows.filter(r=>r.top3).length,rows};
await fs.mkdir(new URL('../verification/upgrade/',import.meta.url),{recursive:true});await fs.writeFile(new URL('../verification/upgrade/retrieval.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report));

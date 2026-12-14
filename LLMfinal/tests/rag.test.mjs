import test from 'node:test';import assert from 'node:assert/strict';
import {retrieve,lookupForInput,DOCUMENTS} from '../dist/knowledge.js';
import {explainWithSources} from '../scripts/rag-core.mjs';
test('unknown query abstains; an error is prioritized over unrelated guide',()=>{
 assert.deepEqual(retrieve('오늘 점심 추천'),[]);
 assert.equal(lookupForInput({guideText:'venv activate',logText:'SyntaxError invalid syntax'})[0].id,'syntax');
});
test('retrieved official references are bounded and dated',()=>{
 for(const d of DOCUMENTS){assert.ok(/^https:\/\/(docs.python.org|pip.pypa.io|packaging.python.org)\//.test(d.url));assert.ok(d.reviewedAt);}
 assert.ok(retrieve('pip venv SyntaxError PermissionError',{limit:99}).length<=3);
});
test('RAG abstains without evidence and makes no model call',async()=>{
 const r=await explainWithSources({input:{logText:'오늘 날씨'}},{fetchImpl:()=>{throw Error('must not call');}});assert.equal(r.abstained,true);
});
test('RAG supplies retrieved context and rejects invented sources',async()=>{
 let sent;const fake=ids=>async(url,options)=>{assert.equal(url,'http://127.0.0.1:11435/api/chat');sent=JSON.parse(options.body);return{ok:true,json:async()=>({done:true,message:{content:JSON.stringify({answer:'현재 환경을 확인하세요.',sourceIds:ids})}})};};
 const body={input:{logText:"ModuleNotFoundError: No module named 'pandas'"}};
 const r=await explainWithSources(body,{fetchImpl:fake(['module'])});assert.equal(r.sources[0].id,'module');assert.ok(JSON.parse(sent.messages[1].content).referenceSummaries.length>0);
 await assert.rejects(explainWithSources(body,{fetchImpl:fake(['invented'])}));
});
test('RAG refuses interrupted output and empty citations',async()=>{
 for(const payload of [{done:true,done_reason:'length'},{done:true,message:{content:'{"answer":"ok","sourceIds":[]}'}}])await assert.rejects(explainWithSources({input:{logText:'SyntaxError'}},{fetchImpl:async()=>({ok:true,json:async()=>payload})}));
});
test('unsupported installation certainty falls back to reviewed summaries',async()=>{
 const r=await explainWithSources({input:{logText:"ModuleNotFoundError: No module named 'pandas'"}},{fetchImpl:async()=>({ok:true,json:async()=>({done:true,message:{content:JSON.stringify({answer:'pandas가 설치되지 않았습니다.',sourceIds:['module']})}})})});
 assert.equal(r.generation,'extractive-fallback');assert.ok(r.answer.includes('모든 Python 환경'));assert.ok(!r.answer.includes('pandas가 설치되지 않았습니다.'));
});

import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {validateRequest,localAnalyze,MODEL} from '../scripts/selfhost-core.mjs';
const dataUrl='data:image/png;base64,'+fs.readFileSync(new URL('../examples/terminal.png',import.meta.url)).toString('base64');
test('selfhost rejects empty, oversized, remote and repeated image roles',()=>{
 for(const b of [{},{input:{guideText:'x'.repeat(8001)}},{images:[{role:'screen',dataUrl:'https://example.org/image.png'}]},{images:[{role:'screen',dataUrl},{role:'screen',dataUrl}]}])assert.throws(()=>validateRequest(b));
});
test('selfhost accepts real screenshot and validates pixel limits',()=>{
 assert.equal(validateRequest({images:[{role:'screen',dataUrl}]}).images.length,1);
 const b=Buffer.alloc(24);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(100000,16);b.writeUInt32BE(100000,20);
 assert.throws(()=>validateRequest({images:[{role:'screen',dataUrl:'data:image/png;base64,'+b.toString('base64')}]}));
});
test('local generation uses fixed loopback model and rejects invented guide evidence',async()=>{
 let sent;
 const result=await localAnalyze({input:{guideText:'Install Python 3.10',logText:'failure'},images:[{role:'screen',dataUrl}]},{fetchImpl:async(url,opts)=>{assert.equal(url,'http://127.0.0.1:11435/api/chat');sent=JSON.parse(opts.body);return{ok:true,json:async()=>({done:true,done_reason:'stop',message:{content:JSON.stringify({observations:'ModuleNotFoundError',extractedGuide:'invented',explanation:'확인하세요.',caveats:[],workflow:[{title:'install',prerequisites:[],evidenceQuote:'invented instruction'}]})}})};}});
 assert.equal(sent.model,MODEL);assert.equal(sent.stream,false);assert.ok(sent.messages[1].images.length);assert.equal(result.workflow.length,0);assert.equal(result.extractedGuide,'');
});
test('truncated and malformed local generations fail explicitly',async()=>{
 for(const payload of [{done:true,done_reason:'length'},{done:true,message:{content:'not json'}}])await assert.rejects(localAnalyze({input:{logText:'SyntaxError'}},{fetchImpl:async()=>({ok:true,json:async()=>payload})}));
});

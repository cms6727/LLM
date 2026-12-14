// Live smoke check: requires Ollama and the downloaded model. Synthetic data only.
import {localAnalyze,MODEL} from './selfhost-core.mjs';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const folder=new URL('../verification/selfhost/',import.meta.url);
await fs.mkdir(folder,{recursive:true});
const cases=[
 {name:'screenshot',body:{input:{guideText:'1. Install Python 3.10 or newer.\n2. Install pandas.\n3. Run import pandas.',logText:''},images:[{role:'screen',dataUrl:'data:image/png;base64,'+(await fs.readFile(new URL('../examples/terminal.png',import.meta.url))).toString('base64')}]}},
 {name:'text',body:{input:{guideText:'1. Python 3.10 이상을 설치합니다.\n2. pandas를 설치합니다.\n3. import pandas를 실행합니다.',logText:"ModuleNotFoundError: No module named 'pandas'"}}}
];
for(const c of cases){
 const result=await localAnalyze(c.body);
 await fs.writeFile(new URL(c.name+'.json',folder),JSON.stringify({checkedAt:new Date().toISOString(),model:MODEL,inputDescription:c.name==='screenshot'?'Synthetic terminal.png + three English guide steps':'Korean guide + pasted pandas error',result},null,2));
 if(c.name==='screenshot'){assert.ok(result.observations.includes('Python 3.11.9'));assert.ok(result.observations.includes("No module named 'pandas'"));}
 else assert.equal(result.observations,'');
 assert.match(result.explanation,/[가-힣]/);
 console.log(c.name+': '+JSON.stringify(result));
}

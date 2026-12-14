import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {readCourseFiles,buildCourseGuide,COURSE_LIMITS} from '../dist/course-inputs.js';
import {analyze} from '../dist/engine.js';
const file=(name,text)=>new File([text],name);
function zip(parts){
 let offset=0;const body=[],central=[];
 for(const [name,text] of Object.entries(parts)){
  const n=Buffer.from(name),data=Buffer.from(text),compressed=deflateRawSync(data);let crc=0xffffffff;
  for(const b of data){crc^=b;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
  const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(8,8);l.writeUInt32LE(crc,14);l.writeUInt32LE(compressed.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(n.length,26);
  body.push(l,n,compressed);const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(compressed.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);central.push(c,n);offset+=l.length+n.length+compressed.length;
 }const c=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(parts).length,8);end.writeUInt16LE(Object.keys(parts).length,10);end.writeUInt32LE(c.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...body,c,end]);
}
function ppt(lines=['pip install numpy','Python 3.11 이상 설치']){
 const slide=t=>`<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:d="http://schemas.openxmlformats.org/drawingml/2006/main"><d:p><d:r><d:t>${t}</d:t></d:r></d:p></p:sld>`;
 return zip({'ppt/presentation.xml':'<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:x="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" x:id="r2"/><p:sldId id="257" x:id="r1"/></p:sldIdLst></p:presentation>','ppt/_rels/presentation.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/></Relationships>','ppt/slides/slide1.xml':slide(lines[0]),'ppt/slides/slide2.xml':slide(lines[1])});
}
test('PPTX uses presentation order and namespaced text with source slide',async()=>{const r=await readCourseFiles([file('lecture.pptx',ppt())]);assert.equal(r.items.find(x=>x.kind==='python').source.index,1);assert.equal(r.items.find(x=>x.kind==='package').source.index,2);assert.equal(r.documents[0].units,2);});

test('reviewed PPT conditions reach the verification engine without a fabricated header step',async()=>{
 const extracted=await readCourseFiles([file('lecture.pptx',ppt())]);
 const guide=buildCourseGuide(extracted.items.filter(item=>item.selected));
 const result=analyze({guideText:guide,logText:'Python 3.11.9',environment:{pythonInstalled:'yes',pythonVersion:'3.11.9',packages:'numpy==2.1.3'}});
 assert.deepEqual(result.steps.map(step=>step.id),['python','packages']);
 assert.equal(result.counts.ready,2);
 assert.equal(result.counts.check,0);
 assert.match(guide,/lecture\.pptx 슬라이드 1/);
 assert.match(guide,/lecture\.pptx 슬라이드 2/);
});
test('concept slides do not become invented requirements',async()=>{const r=await readCourseFiles([file('concept.pptx',ppt(['BERT와 transformers 개념','Python과 임베딩 소개']))]);assert.equal(r.items.length,0);assert.match(r.warnings[0],/찾지 못/);});
test('notebook ignores outputs and markdown; comments and imports require review',async()=>{const nb={cells:[{cell_type:'markdown',source:['pip install fake']},{cell_type:'code',source:['# pip install pandas==2.2.3\n','import sklearn\n'],outputs:[{text:'pip install evil'}]}]};const r=await readCourseFiles([file('a.ipynb',JSON.stringify(nb))]);assert.deepEqual(r.items.map(x=>x.value),['pandas==2.2.3','sklearn']);assert.ok(r.items.every(x=>!x.selected));assert.ok(r.items.every(x=>x.source.index===2));assert.match(buildCourseGuide([r.items[1]]),/scikit-learn/);});
test('Python docstrings, stdlib and relative imports are not requirements; line source is retained',async()=>{const r=await readCourseFiles([file('a.py','"""\nimport fake\n"""\nimport os\nfrom .utils import helper\nimport torch\n')]);assert.deepEqual(r.items.map(x=>x.value),['torch']);assert.equal(r.items[0].source.index,6);});
test('requirements paths and compound shell commands are not package names',async()=>{for(const s of ['pip install -r requirements.txt','pip install pandas; rm -rf stuff','pip install --index-url https://example.com torch']){const r=await readCourseFiles([file('a.py',s)]);assert.equal(r.items.length,0);assert.ok(r.warnings.length);}});
test('unknown imports do not invent install names',async()=>{const r=await readCourseFiles([file('a.py','import my_project\n')]);assert.equal(r.items[0].selected,false);assert.doesNotMatch(buildCourseGuide(r.items),/pip install/);});
test('invalid, truncated, oversize and binary inputs fail clearly',async()=>{await assert.rejects(readCourseFiles([file('a.pptx',ppt().subarray(0,80))]));await assert.rejects(readCourseFiles([file('a.ipynb','{bad')]));await assert.rejects(readCourseFiles([file('a.py','a\0b')]));await assert.rejects(readCourseFiles([{name:'a.py',size:COURSE_LIMITS.fileBytes+1,arrayBuffer:async()=>new ArrayBuffer(0)}]),/30MB/);await assert.rejects(readCourseFiles([file('a.exe','hi')]));});
test('code strings containing credentials are not reproduced as evidence',async()=>{const r=await readCourseFiles([file('a.py','import openai # api_key=sk-abcdefghijklmnop\n')]);assert.equal(r.items.length,1);assert.doesNotMatch(r.items[0].evidence,/abcdefghijklmnop/);});

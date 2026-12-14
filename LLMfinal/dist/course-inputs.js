/** 수업 자료의 텍스트를 로컬에서 읽는다. 파일 속 코드·명령은 실행하지 않는다. */
export const COURSE_LIMITS = Object.freeze({ files: 8, fileBytes: 30 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, textBytes: 4 * 1024 * 1024, xmlBytes: 2 * 1024 * 1024, xmlTotal: 8 * 1024 * 1024, entries: 12000, slides: 300, cells: 2000, items: 240, guideChars: 40000 });
const td = new TextDecoder('utf-8', { fatal: true });
const NS = { rel: ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships'], drawing: ['http://schemas.openxmlformats.org/drawingml/2006/main', 'http://purl.oclc.org/ooxml/drawingml/main'] };
const STANDARD = new Set(('abc argparse array ast asyncio base64 bisect builtins calendar collections concurrent contextlib copy csv ctypes dataclasses datetime decimal difflib dis email enum errno functools gc getpass glob gzip hashlib heapq hmac html http importlib inspect io itertools json keyword locale logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re resource secrets select shlex shutil signal site socket sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit token tokenize traceback types typing unittest urllib uuid venv warnings weakref webbrowser xml zipfile zoneinfo __future__').split(' '));
const PACKAGES = { numpy:'numpy', pandas:'pandas', torch:'torch', tensorflow:'tensorflow', transformers:'transformers', sentence_transformers:'sentence-transformers', datasets:'datasets', sklearn:'scikit-learn', scipy:'scipy', matplotlib:'matplotlib', seaborn:'seaborn', plotly:'plotly', tqdm:'tqdm', requests:'requests', openai:'openai', PIL:'pillow', cv2:'opencv-python', yaml:'pyyaml', peft:'peft', trl:'trl', accelerate:'accelerate', bitsandbytes:'bitsandbytes', bertopic:'bertopic', umap:'umap-learn', hdbscan:'hdbscan', tokenizers:'tokenizers', huggingface_hub:'huggingface-hub', langchain:'langchain', langchain_core:'langchain-core', langchain_community:'langchain-community', langchain_openai:'langchain-openai', chromadb:'chromadb', faiss:'faiss-cpu', nltk:'nltk', spacy:'spacy', evaluate:'evaluate', gensim:'gensim', wandb:'wandb', gradio:'gradio', streamlit:'streamlit', dotenv:'python-dotenv', tiktoken:'tiktoken', llama_cpp:'llama-cpp-python' };
const ext = name => String(name).split('.').pop().toLowerCase();
const fail = message => { throw new Error(message); };
const u16 = (v,p) => v.getUint16(p,true), u32 = (v,p) => v.getUint32(p,true);
const safeName = name => !name.startsWith('/') && !name.includes('\\') && !name.split('/').includes('..') && !name.includes('\0');
function decode(bytes) { try { return td.decode(bytes).replace(/^\uFEFF/,''); } catch { fail('UTF-8 텍스트를 읽지 못했습니다. 정상적인 파일로 다시 저장해 주세요.'); } }
function crc32(bytes) { let n=0xffffffff; for(const b of bytes) { n^=b; for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0); } return (n^0xffffffff)>>>0; }

// 중앙 디렉터리를 먼저 검증하고 필요한 XML만 제한된 스트림으로 해제한다.
function zipEntries(bytes) {
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength); let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(v,p)===0x06054b50 && p+22+u16(v,p+20)===bytes.length){end=p;break;}
 if(end<0)fail('손상되었거나 PPTX 형식이 아닌 파일입니다.');
 const count=u16(v,end+10),size=u32(v,end+12),offset=u32(v,end+16);
 if(u16(v,end+4)||u16(v,end+6)||count!==u16(v,end+8)||count===65535||offset===0xffffffff)fail('분할 ZIP 또는 ZIP64 형식은 지원하지 않습니다.');
 if(count>COURSE_LIMITS.entries||offset+size!==end)fail('PPTX 파일 구조나 항목 수를 확인할 수 없습니다.');
 const map=new Map();let p=offset;
 for(let i=0;i<count;i++) {
  if(p+46>end||u32(v,p)!==0x02014b50)fail('PPTX 파일 목록이 손상되었습니다.');
  const flags=u16(v,p+8),method=u16(v,p+10),crc=u32(v,p+16),compressed=u32(v,p+20),uncompressed=u32(v,p+24),nl=u16(v,p+28),el=u16(v,p+30),cl=u16(v,p+32),at=u32(v,p+42);
  if(p+46+nl+el+cl>end)fail('PPTX 파일 목록이 잘렸습니다.');
  const name=decode(bytes.subarray(p+46,p+46+nl));
  if(!safeName(name)||map.has(name)||flags&1||![0,8].includes(method)||uncompressed===0xffffffff||compressed===0xffffffff)fail('지원하지 않거나 안전하게 읽을 수 없는 PPTX 구조입니다.');
  if(at+30>offset||u32(v,at)!==0x04034b50||u16(v,at+8)!==method||(u16(v,at+6)&1))fail('PPTX 내부 파일 정보가 일치하지 않습니다.');
  const localNameLength=u16(v,at+26),extra=u16(v,at+28),start=at+30+localNameLength+extra;
  if(start+compressed>offset||decode(bytes.subarray(at+30,at+30+localNameLength))!==name)fail('PPTX 내부 파일의 범위가 올바르지 않습니다.');
  map.set(name,{name,method,crc,compressed,uncompressed,start});p+=46+nl+el+cl;
 }
 if(p!==end)fail('PPTX 파일 목록의 길이가 일치하지 않습니다.');
 return map;
}
async function unzipXml(bytes,entry,budget) {
 if(!entry)fail('PPTX에서 필요한 슬라이드 정보를 찾지 못했습니다.');
 if(entry.uncompressed>COURSE_LIMITS.xmlBytes || budget.value+entry.uncompressed>COURSE_LIMITS.xmlTotal || entry.uncompressed>Math.max(4096,entry.compressed*250))fail('PPTX 텍스트 압축 크기가 너무 큽니다. 자료를 나누어 올려 주세요.');
 const raw=bytes.subarray(entry.start,entry.start+entry.compressed);let result;
 if(entry.method===0)result=raw;
 else {
  let stream;try{stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{fail('이 브라우저는 PPTX 압축 읽기를 지원하지 않습니다. 최신 Chrome 또는 Edge를 사용해 주세요.');}
  const reader=stream.getReader(),chunks=[];let length=0;
  try { while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>entry.uncompressed||length>COURSE_LIMITS.xmlBytes||budget.value+length>COURSE_LIMITS.xmlTotal){await reader.cancel();fail('PPTX 압축 해제 한도를 넘었습니다.');}chunks.push(value);} } catch(error){throw new Error(error.message?.includes('한도')?error.message:'PPTX 텍스트 압축이 손상되었습니다.');}
  result=new Uint8Array(length);let at=0;for(const c of chunks){result.set(c,at);at+=c.length;}
 }
 if(result.length!==entry.uncompressed||crc32(result)!==entry.crc)fail('PPTX 텍스트 길이나 체크섬이 일치하지 않습니다.');
 budget.value+=result.length;return decode(result);
}
function entity(text) {
 return text.replace(/&([^;]+);/g,(_,value)=>{if(value==='amp')return '&';if(value==='lt')return '<';if(value==='gt')return '>';if(value==='quot')return '"';if(value==='apos')return "'";let n;if(/^#x[0-9a-f]+$/i.test(value))n=parseInt(value.slice(2),16);else if(/^#\d+$/.test(value))n=Number(value.slice(1));else fail('지원하지 않는 XML 엔터티입니다.');if(!n||n>0x10ffff||(n>=0xd800&&n<=0xdfff))fail('잘못된 XML 문자입니다.');return String.fromCodePoint(n);});
}
// 작은 네임스페이스 인식 XML 판독기. 외부 엔터티/DTD는 처리하지 않는다.
function xmlEvents(xml,visit) {
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))fail('DTD가 포함된 XML은 지원하지 않습니다.');
 const stack=[],tokens=/<\?[^]*?\?>|<!--[^]*?-->|<!\[CDATA\[[^]*?\]\]>|<[^>]*>|[^<]+/g;let position=0,rootCount=0;
 for(const m of xml.matchAll(tokens)) {
  if(m.index!==position)fail('XML 형식이 올바르지 않습니다.');position=m.index+m[0].length;const token=m[0];
  if(token.startsWith('<?')||token.startsWith('<!--'))continue;
  if(token.startsWith('<![CDATA[')){visit({type:'text',text:token.slice(9,-3),parent:stack.at(-1)});continue;}
  if(!token.startsWith('<')){if(!stack.length&&token.trim())fail('XML 루트 밖에 텍스트가 있습니다.');visit({type:'text',text:entity(token),parent:stack.at(-1)});continue;}
  if(token.startsWith('</')){const name=token.slice(2,-1).trim(),top=stack.pop();if(!top||name!==top.name)fail('XML 태그가 일치하지 않습니다.');visit({type:'end',...top});continue;}
  const start=token.match(/^<([\w:.-]+)([^]*?)\/?\s*>$/);if(!start)fail('XML 태그를 읽지 못했습니다.');
  const attrs={},raw=start[2];let used='';const attrPattern=/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;let at=0;
  for(const a of raw.matchAll(attrPattern)){if(raw.slice(at,a.index).trim())fail('XML 속성이 올바르지 않습니다.');if(Object.hasOwn(attrs,a[1]))fail('XML 속성이 중복되었습니다.');attrs[a[1]]=entity(a[2]??a[3]);at=a.index+a[0].length;}
  if(raw.slice(at).trim())fail('XML 속성이 잘렸습니다.');
  const ns={...(stack.at(-1)?.ns||{})};for(const [k,val]of Object.entries(attrs)){if(k==='xmlns')ns['']=val;else if(k.startsWith('xmlns:'))ns[k.slice(6)]=val;}
  const [prefix,local]=start[1].includes(':')?start[1].split(':'):['',start[1]],item={name:start[1],local,uri:ns[prefix]||'',attrs,ns};
  if(!stack.length&&++rootCount>1)fail('XML 루트가 여러 개입니다.');visit({type:'start',...item});
  if(/\/\s*>$/.test(token))visit({type:'end',...item});else stack.push(item);
 }
 if(position!==xml.length||stack.length||rootCount!==1)fail('XML 파일이 잘렸습니다.');
}
function relId(event){for(const [name,val]of Object.entries(event.attrs)){const [prefix,local]=name.split(':');if(local==='id'&&NS.rel.includes(event.ns[prefix]))return val;}return null;}
function partPath(target) {const bits=(target.startsWith('/')?target.slice(1):'ppt/'+target).split('/'),out=[];for(const b of bits){if(b==='.'||b==='')continue;if(b==='..'){if(!out.length)fail('잘못된 PPTX 경로입니다.');out.pop();}else out.push(b);}const result=out.join('/');if(!/^ppt\/slides\/[^/]+\.xml$/.test(result))fail('슬라이드 경로를 확인할 수 없습니다.');return result;}
async function pptUnits(bytes) {
 const entries=zipEntries(bytes),budget={value:0},ids=[],relations=new Map();
 const presentation=await unzipXml(bytes,entries.get('ppt/presentation.xml'),budget);
 xmlEvents(presentation,e=>{if(e.type==='start'&&e.local==='sldId'){const id=relId(e);if(!id)fail('슬라이드 순서 정보가 없습니다.');ids.push(id);}});
 if(!ids.length||ids.length>COURSE_LIMITS.slides||new Set(ids).size!==ids.length)fail('슬라이드는 1~300장으로 나누어 올려 주세요.');
 const rels=await unzipXml(bytes,entries.get('ppt/_rels/presentation.xml.rels'),budget);
 xmlEvents(rels,e=>{if(e.type==='start'&&e.local==='Relationship'&&/\/slide$/.test(e.attrs.Type||'')){if(e.attrs.TargetMode==='External')fail('외부 링크 슬라이드는 읽지 않습니다.');if(relations.has(e.attrs.Id))fail('슬라이드 연결 정보가 중복되었습니다.');relations.set(e.attrs.Id,partPath(e.attrs.Target||''));}});
 const units=[];
 for(let i=0;i<ids.length;i++) {
  const xml=await unzipXml(bytes,entries.get(relations.get(ids[i])),budget);let line='',lines=[];
  xmlEvents(xml,e=>{if(e.type==='text'&&e.parent?.local==='t'&&NS.drawing.includes(e.parent.uri))line+=e.text;if(e.type==='end'&&e.local==='p'&&NS.drawing.includes(e.uri)){if(line.trim())lines.push(line.trim());line='';}});
  if(line.trim())lines.push(line.trim());units.push({unit:'슬라이드',index:i+1,text:lines.join('\n')});
 }
 return units;
}
function cleanEvidence(value){return String(value).replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|hf_[A-Za-z0-9]{12,})\b/g,'[키 가림]').replace(/((?:api[_-]?key|token|password)\s*[=:]\s*)["']?[^\s"']+/gi,'$1[가림]').slice(0,350);}
function extract(units,file,warnings) {
 const items=[];const add=(kind,label,value,unit,line,selected,extra={})=>{if(items.length>=COURSE_LIMITS.items)return;items.push({kind,label,value,evidence:cleanEvidence(line),source:{file,unit:unit.unit,index:unit.index},selected,...extra});};
 for(const unit of units) {
  let inTriple=null;
  for(const [lineIndex,raw] of unit.text.split(/\r?\n/).entries()) {
   const currentUnit=unit.unit==='행'?{...unit,index:unit.index+lineIndex}:unit;
   const line=raw.trim();if(!line)continue;
   // Python 문자열/도큐스트링의 import 예시는 실행 코드로 취급하지 않는다.
   if(unit.unit!=='슬라이드') {const starts=line.match(/^(?:[rubf]{0,2})?("""|''')/i);if(inTriple){if(line.includes(inTriple))inTriple=null;continue;}if(starts){if(line.indexOf(starts[1],starts[0].length)<0)inTriple=starts[1];continue;}}
   const commented=/^#/.test(line),code=line.replace(/^#+\s*/,'').replace(/^[!%]\s*/,'');
   const pip=code.match(/^(?:(?:python(?:3)?|py)(?:\s+-\d(?:\.\d+)?)?\s+-m\s+)?pip3?\s+install\s+(.+)$/i);
   if(pip) {
    const tail=pip[1].replace(/\s+#.*$/,'');const tokens=tail.match(/"[^"]*"|'[^']*'|\S+/g)||[];let unsupported=/[;&|`$]/.test(tail),candidates=[];
    for(const rawToken of tokens){const token=rawToken.replace(/^(?:"|')|(?:"|')$/g,'');if(/^-(?:U|q)$|^--(?:upgrade|quiet|no-cache-dir|user|break-system-packages)$/.test(token))continue;const m=token.match(/^([A-Za-z0-9][A-Za-z0-9_.-]{0,79})(?:(==|>=|<=|>|<|~=)(\d+(?:\.\d+)*(?:[a-z]\d*)?))?$/i);if(!m){unsupported=true;continue;}candidates.push({token,m});}
    if(unsupported){warnings.push(`${file} ${currentUnit.unit} ${currentUnit.index}: URL·경로·복합 옵션이 있는 설치 명령은 자동 반영하지 않습니다. 원문을 확인하세요.`);continue;}
    for(const {token,m} of candidates)add('package',(commented?'주석 속 설치 예시: ':'설치 패키지: ')+token,token,currentUnit,line,!commented,{package:m[1],operator:m[2]||'',version:m[3]||'',explicit:!commented,optional:commented});
    continue;
   }
   const version=code.match(/\bPython\s*(?:버전\s*)?(>=|<=|==|>|<|=)?\s*v?(\d+\.\d+(?:\.\d+)?)(?:\s*(이상|이하|\+))?/i);
   if(version&&(/필요|요구|이상|이하|설치|사용|require|install|use\b|>=|<=/i.test(code))) {const op=version[3]==='이상'||version[3]==='+'?'>=':version[3]==='이하'?'<=':version[1]||'==';add('python','Python 버전 조건: '+op+' '+version[2],`Python ${op} ${version[2]}`,currentUnit,line,!commented,{explicit:true});}
   if(/^(?:python3?|py)\s+-m\s+venv\s+[A-Za-z0-9_.\/-]+$/.test(code))add('venv','가상환경 생성 명령',code,currentUnit,line,!commented,{explicit:true});
   if(/^(?:python3?|py)\s+[A-Za-z0-9_.\/-]+\.py(?:\s+--?[A-Za-z0-9_-]+(?:[ =][A-Za-z0-9_.\/-]+)?)*$/.test(code))add('command','Python 파일 실행 명령',code,currentUnit,line,!commented,{explicit:true});
   if(commented)continue;
   const from=code.match(/^from\s+([A-Za-z_][A-Za-z0-9_.]*)\s+import\s+/),ordinary=code.match(/^import\s+([A-Za-z_][A-Za-z0-9_., \t]*(?:\s+as\s+\w+)?)\s*(?:#.*)?$/);
   const modules=from?[from[1]]:ordinary?ordinary[1].split(',').map(x=>x.trim().split(/\s+as\s+/)[0]):[];
   for(const name of modules){const root=name.split('.')[0];if(STANDARD.has(root))continue;const pkg=PACKAGES[root];add('import',pkg?`코드의 라이브러리 후보: ${pkg}`:`모듈 후보: ${root} (패키지명 확인 필요)`,root,currentUnit,line,false,{package:pkg||null,explicit:false});}
   const model=code.match(/(?:from_pretrained|SentenceTransformer)\s*\(\s*["']([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)["']/);
   if(model)add('resource','모델 다운로드 확인: '+model[1],model[1],currentUnit,line,false,{explicit:false});
   if(/(?:device\s*=\s*["']cuda(?:\:\d+)?["']|\.to\(\s*["']cuda["']\s*\))/.test(code))add('environment','CUDA 사용 코드 확인', 'CUDA',currentUnit,line,false,{explicit:false});
  }
 }
 return items;
}

export async function readCourseFiles(files) {
 files=Array.from(files||[]);if(!files.length||files.length>COURSE_LIMITS.files)fail('PPTX·PY·IPYNB 파일을 1~8개 선택해 주세요.');
 let total=0;for(const f of files){if(!f||typeof f.arrayBuffer!=='function'||!Number.isFinite(f.size)||!f.size)fail('내용이 없는 파일이거나 파일을 읽을 수 없습니다.');if(!['pptx','py','ipynb'].includes(ext(f.name)))fail('수업 자료는 PPTX, PY, IPYNB 형식으로 선택해 주세요.');if(f.size>COURSE_LIMITS.fileBytes)fail('수업 자료는 파일당 30MB 이하로 올려 주세요.');total+=f.size;}if(total>COURSE_LIMITS.totalBytes)fail('수업 자료의 합계가 50MB를 넘습니다. 나누어 선택해 주세요.');
 const documents=[],warnings=[],items=[];
 for(const f of files) {
  const bytes=new Uint8Array(await f.arrayBuffer());if(bytes.length!==f.size)fail('파일 크기 정보가 일치하지 않습니다.');let units;
  if(ext(f.name)==='pptx')units=await pptUnits(bytes);
  else {if(bytes.length>COURSE_LIMITS.textBytes)fail('코드·노트북 파일은 4MB 이하로 나누어 주세요.');const text=decode(bytes);if(text.includes('\0'))fail('코드 파일에 바이너리 문자가 있습니다.');if(ext(f.name)==='py')units=[{unit:'행',index:1,text}];else {let nb;try{nb=JSON.parse(text);}catch{fail('IPYNB 파일의 JSON이 올바르지 않습니다.');}if(!Array.isArray(nb.cells)||nb.cells.length>COURSE_LIMITS.cells)fail('노트북 셀 구조를 읽지 못했거나 2,000셀을 넘습니다.');units=[];nb.cells.forEach((cell,i)=>{if(cell.cell_type!=='code')return;if(typeof cell.source!=='string'&&(!Array.isArray(cell.source)||!cell.source.every(x=>typeof x==='string')))fail('노트북 코드 셀의 source가 올바르지 않습니다.');units.push({unit:'셀',index:i+1,text:Array.isArray(cell.source)?cell.source.join(''):cell.source});});}}
  const found=extract(units,f.name,warnings),empty=units.filter(x=>!x.text.trim()).length;
  documents.push({name:f.name,units:units.length,kind:ext(f.name),textUnits:units.length-empty});
  if(!found.length)warnings.push(`${f.name}: 명시적인 실습 조건 후보를 찾지 못했습니다. 개념 설명만으로 설치 조건을 만들지 않습니다.`);
  if(ext(f.name)==='pptx'&&empty)warnings.push(`${f.name}: ${empty}개 슬라이드에서 텍스트를 찾지 못했습니다. 이미지 속 코드는 자동으로 읽지 않습니다.`);
  items.push(...found);
 }
 const byKey=new Map();for(const item of items){const key=item.kind+'|'+item.value+'|'+item.optional;if(byKey.has(key)){const old=byKey.get(key);old.sources??=[old.source];old.sources.push(item.source);}else byKey.set(key,item);}
 const dedup=[...byKey.values()];if(dedup.length>=COURSE_LIMITS.items)warnings.push('후보가 많아 앞의 240개만 표시합니다. 필요한 파일을 나누어 선택해 주세요.');
 return {items:dedup.slice(0,COURSE_LIMITS.items).map((item,i)=>({id:'course-'+i,...item})),warnings:[...new Set(warnings)],documents};
}
export function buildCourseGuide(items) {
 if(!Array.isArray(items)||!items.length)return '';
 // 안내문에는 실제 조건만 넣는다. 설명용 머리말의 ‘확인’이 검사 단계로 오인되지 않게 한다.
 const lines=[];
 for(const item of items){if(!item?.source)continue;const loc=`${item.source.file} ${item.source.unit} ${item.source.index}`;let instruction;
  if(item.kind==='package')instruction=`python -m pip install ${item.value}`;
  else if(item.kind==='import')instruction=item.package?`python -m pip install ${item.package}\nimport ${item.value}`:`참고 모듈 이름: ${item.value}. 배포 패키지 이름과 프로젝트 내부 모듈 여부를 확인하세요.`;
  else if(['python','venv','command'].includes(item.kind))instruction=item.value;
  else if(item.kind==='resource')instruction=`모델 자료 ${item.value}: 다운로드 및 접근 권한을 확인하세요.`;
  else if(item.kind==='environment')instruction='CUDA 사용 코드가 있습니다. 현재 실행 환경의 GPU 지원 여부를 별도로 확인하세요.';
  else continue;
  lines.push(`[출처: ${loc}]\n${instruction}`);
 }
 const result=lines.join('\n\n');if(result.length>COURSE_LIMITS.guideChars)fail('선택한 조건이 40,000자를 넘습니다. 항목 수를 줄여 주세요.');return result;
}

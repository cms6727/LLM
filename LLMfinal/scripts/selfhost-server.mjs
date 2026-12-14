import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {explainWithSources} from './rag-core.mjs';
import {MODEL,localAnalyze} from './selfhost-core.mjs';
const port=Number(process.env.PORT||8793),root=fileURLToPath(new URL('../dist/',import.meta.url));
const allowed=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);let busy=false;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.wasm':'application/wasm','.pdf':'application/pdf'};
function json(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
const server=createServer(async(req,res)=>{
 if(!allowed.has(req.headers.host))return json(res,403,{error:'허용되지 않은 호스트입니다.'});
 if(req.headers.origin){let origin;try{origin=new URL(req.headers.origin);}catch{return json(res,403,{error:'허용되지 않은 Origin입니다.'});}if(origin.protocol!=='http:'||!allowed.has(origin.host))return json(res,403,{error:'같은 사이트에서만 요청할 수 있습니다.'});}
 const url=new URL(req.url,`http://127.0.0.1:${port}`);
 if(url.pathname==='/api/selfhost/health'){
  if(req.method!=='GET')return json(res,405,{error:'GET only'});
  try{const r=await fetch('http://127.0.0.1:11435/api/tags',{signal:AbortSignal.timeout(3000)});if(!r.ok)throw Error();const t=await r.json();return json(res,200,{apiVersion:2,ready:t.models?.some(m=>m.name===MODEL)||false,model:MODEL,busy});}catch{return json(res,503,{ready:false,error:'Ollama가 실행 중인지 확인하세요.'});}
 }
 if(['/api/selfhost/analyze','/api/selfhost/explain'].includes(url.pathname)){
  if(req.method!=='POST')return json(res,405,{error:'POST only'});
  if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'JSON만 지원합니다.'});
  if(busy)return json(res,429,{error:'다른 자료를 분석 중입니다. 잠시 후 다시 시도하세요.'});
  if(Number(req.headers['content-length'])>15*1024*1024)return json(res,413,{error:'전송 자료가 너무 큽니다.'});
  busy=true;const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),240000);res.on('close',()=>{if(!res.writableEnded)controller.abort();});
  try{let size=0,chunks=[];for await(const part of req){size+=part.length;if(size>15*1024*1024)throw Error('전송 자료가 너무 큽니다.');chunks.push(part);}let body;try{body=JSON.parse(Buffer.concat(chunks));}catch{throw Error('입력 JSON 형식을 확인하세요.');}
   const result=await (url.pathname.endsWith('/explain')?explainWithSources:localAnalyze)(body,{signal:controller.signal});return json(res,200,result);
  }catch(e){if(!res.destroyed)json(res,400,{error:controller.signal.aborted?'분석 시간이 초과되었습니다. 이미지나 글을 줄여 주세요.':e instanceof TypeError?'자체 모델 서버와 연결되지 않았습니다.':e.message});}
  finally{clearTimeout(timer);busy=false;}return;
 }
 if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Method not allowed'});
 try{const name=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);const file=path.resolve(root,'.'+name);const rel=path.relative(root,file);if(rel.startsWith('..')||path.isAbsolute(rel)||rel.split(/[\\/]/).some(p=>p.startsWith('.')))return json(res,403,{error:'Forbidden'});if(!(await stat(file)).isFile())throw Error();const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:data);}catch{json(res,404,{error:'Not found'});}
});
server.requestTimeout=300000;server.listen(port,'127.0.0.1',()=>console.log(`InstructionGap 자체 모델: http://127.0.0.1:${port}/index.html`));

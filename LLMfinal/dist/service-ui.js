// One screen for manual input, local OCR, evidence retrieval and rechecking.
export let modelReady=false;
const $=id=>document.getElementById(id);
export async function refreshModel(){
 modelReady=false;
 if(!['localhost','127.0.0.1'].includes(location.hostname)){
  $('model-status').textContent='온라인 기본 서비스 · 문서 근거 검색·오류 분류 사용 가능';
  $('model-help').textContent='캡처 판독과 생성 설명은 준비된 PC에서 start-selfhost.cmd 실행 후 로컬 주소로 이용하세요. 공개 사이트에는 GPU 서버가 연결되어 있지 않습니다.';
 }else{
  try{const r=await fetch('/api/selfhost/health',{signal:AbortSignal.timeout(4000)});const s=await r.json();modelReady=r.ok&&s.ready&&s.apiVersion===2;$('model-status').textContent=modelReady?'자체 모델 연결됨 · 이 PC에서 캡처 판독·근거 기반 설명 가능':'기본 검사 사용 가능 · 자체 모델 서버 확인 필요';}catch{$('model-status').textContent='기본 검사 사용 가능 · 자체 모델 서버 꺼짐';}
  $('model-help').textContent=modelReady?'입력 자료는 이 PC의 모델에서 처리합니다. 판독한 글자를 확인한 뒤 검증하세요.':'start-selfhost.cmd를 실행한 뒤 연결 확인을 누르세요. 텍스트 검사는 지금도 사용할 수 있습니다.';
 }
 $('read-images').disabled=!modelReady;
}
export async function callLocal(path,body){if((body.input?.guideText?.length||0)>8000||(body.input?.logText?.length||0)>6000)throw Error('자체 모델 설명은 안내문 8,000자, 오류·확인한 화면 합계 6,000자까지 가능합니다. 필요한 부분만 남기고 재검증하세요.');const r=await fetch('/api/selfhost/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(245000)});let data;try{data=await r.json();}catch{throw Error('자체 모델 서버가 연결되지 않았습니다.');}if(!r.ok)throw Error(data.error||'분석 요청에 실패했습니다.');return data;}
export function showSources(sources){
 const root=$('source-cards');root.replaceChildren();
 if(!sources.length){root.textContent='관련 문서 근거를 찾지 못했습니다. 오류 원문을 더 입력하거나 공식 문서에서 확인하세요.';return;}
 for(const s of sources){const card=document.createElement('article');card.className='source-card';const h=document.createElement('h4');h.textContent=s.title;const summary=document.createElement('p');summary.textContent=s.summary;const list=document.createElement('ul');for(const item of s.checks){const li=document.createElement('li');li.textContent=item;list.append(li);}const a=document.createElement('a');a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=s.publisher+' · 원문 확인';const meta=document.createElement('small');meta.textContent=s.kind+' · 검토 '+s.reviewedAt;card.append(h,summary,list);for(const command of s.commands){const code=document.createElement('code');code.textContent=command;card.append(code);}card.append(a,meta);root.append(card);}
}

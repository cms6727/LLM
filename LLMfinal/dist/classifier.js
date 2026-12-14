// Learned TF-IDF + logistic-regression parameters; no log text leaves the browser.
let pending;
export const LABEL_INFO = {
 command_not_found: ['명령 실행 경로 문제', 'Python 실행 명령과 PATH, 인터프리터 위치를 확인하세요.'],
 module_missing: ['모듈을 찾지 못함', '실행 중인 Python과 패키지를 설치한 환경이 같은지 확인하세요.'],
 syntax: ['코드 문법 문제', '오류 행의 괄호, 따옴표, 콜론과 들여쓰기를 확인하세요.'],
 permission: ['파일 접근·권한 문제', '대상 경로의 권한, 읽기 전용 여부와 파일 사용 여부를 확인하세요.'],
 dependency: ['설치·호환성 문제', 'Python 버전, 패키지 요구 버전과 설치 실패 원문을 확인하세요.'],
 other: ['기타·분류 범위 밖', '이 분류는 정상이라는 뜻이 아닙니다. 오류 원문을 별도로 확인하세요.']
};
export async function loadClassifier() {
 if (!pending) pending = fetch(new URL('./trained/classifier.json',import.meta.url)).then(r=>{if(!r.ok)throw new Error('학습 모델을 불러오지 못했습니다.');return r.json();}).catch(e=>{pending=null;throw e;});
 return pending;
}
export function scoreLog(raw, model) {
 const text=String(raw||'').slice(-15000).toLowerCase().replace(/\s\s+/g,' ');
 if (!text.trim()) return {label:null,abstained:true,reason:'오류 로그를 입력하면 분류할 수 있습니다.',ranking:[]};
 const counts=new Map();
 for(let n=3;n<=5;n++)for(let i=0;i<=text.length-n;i++){
  const k=text.slice(i,i+n);if(Object.hasOwn(model.vocabulary,k)){const j=model.vocabulary[k];counts.set(j,(counts.get(j)||0)+1);}
 }
 let norm=0;for(const [j,v] of counts){const x=v*model.idf[j];counts.set(j,x);norm+=x*x;}
 norm=Math.sqrt(norm);if(!norm)return {label:null,abstained:true,reason:'학습 자료와 겹치는 표현이 부족합니다.',ranking:[]};
 const scores=model.weights.map((ws,i)=>{let s=model.bias[i];for(const [j,x] of counts)s+=ws[j]*x/norm;return s;});
 const max=Math.max(...scores),ex=scores.map(s=>Math.exp(s-max)),sum=ex.reduce((a,b)=>a+b,0);
 const ranking=model.labels.map((label,i)=>({label,score:ex[i]/sum})).sort((a,b)=>b.score-a.score);
 // A conservative UI guard, fixed policy; not calibrated probabilities or an evaluated confidence guarantee.
 const abstained=ranking[0].score<.55 || ranking[0].score-ranking[1].score<.15;
 return {label:abstained?null:ranking[0].label,abstained,reason:abstained?'후보가 뚜렷하지 않아 추가 확인이 필요합니다.':'학습 모델의 참고 예측입니다. 원문과 함께 확인하세요.',ranking,model:'TF-IDF + Logistic Regression'};
}
export async function classifyLog(text){return scoreLog(text,await loadClassifier());}

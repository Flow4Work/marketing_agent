// Isolated simulation only. This never opens a real browser or posts online.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(path.join(root,'screenshots'),{recursive:true});
const tmp=fs.mkdtempSync(path.join(root,'screenshots','qa-publish-safety-'));
const base='http://127.0.0.1:13879';let child,failed=0;
const check=(name,pass)=>{console.log((pass?'PASS ':'FAIL ')+name);if(!pass)failed++;};
const api=async(route,body)=>{const r=await fetch(base+route,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {http:r.status,...await r.json()};};
const stop=async()=>{if(child?.exitCode===null){child.kill();await new Promise(r=>child.once('exit',r));}};
const start=async crash=>{
 child=spawn(process.execPath,['server.js'],{cwd:tmp,env:{...process.env,PORT:'13879',QA_CRASH:crash?'1':'0'},windowsHide:true,stdio:'ignore'});
 for(let i=0;i<60;i++){try{if((await api('/api/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,50));}throw Error('fixture unavailable');
};
try{
 fs.copyFileSync(path.join(root,'server.js'),path.join(tmp,'server.js'));fs.copyFileSync(path.join(root,'comment-analyzer.mjs'),path.join(tmp,'comment-analyzer.mjs'));fs.writeFileSync(path.join(tmp,'package.json'),' {"type":"module"}');
 fs.writeFileSync(path.join(tmp,'failure-capture.mjs'),"import fs from 'node:fs'; export async function captureFailureDashboard({path}){fs.writeFileSync(path,'SIMULATION');}");
 fs.writeFileSync(path.join(tmp,'browser-accounts.mjs'),`
 import fs from 'node:fs';let typed='';
 export async function connectAccount(){return {on(){},async newPage(){return {
  async goto(){},async close(){},async screenshot(o){fs.writeFileSync(o.path,'SIMULATION');},async waitForFunction(){return true;},
  locator(selector){const obj={first(){return obj;},async waitFor(){},async scrollIntoViewIfNeeded(){},async isVisible(){return !selector.includes('signin')&&!selector.includes('accounts.google.com');},async isEnabled(){return true;},async innerText(){return selector.includes('active-account')?'QA Channel\\n@qa\\n내 채널 보기':typed;},async pressSequentially(t){typed=t;},async evaluateAll(){return 0;},async click(){if(selector.includes('#submit-button')){const log=JSON.parse(fs.readFileSync('data/activity.json'));if(!log.some(x=>x.result==='unverified'))throw Error('missing pre-click journal');if(process.env.QA_CRASH==='1')process.exit(17);}}};return obj;}
 };}};}
 `);
 const payload={id:'CCCCCCCCCCC',profile:'유튜브3',comment:'6년간 믿어온 관계에서 이런 일을 겪었다는 사연이 마음에 남네요. 인연을 어떻게 바라볼지 운명원 연애 사주도 궁금해집니다.',confirmed:true};
 await start(false);
 check('문자열 승인 거부',(await api('/api/publish',{...payload,confirmed:'true'})).http===400);
 const prep=await api('/api/prepare',payload);check('게시 없는 한 글자 입력 경로',prep.prepared===true&&(await api('/api/status')).used===0);
 await stop();await start(true);
 try{await api('/api/publish',payload);}catch{}
 await new Promise(r=>setTimeout(r,150));
 const journal=JSON.parse(fs.readFileSync(path.join(tmp,'data','activity.json')));
 check('클릭 직전 영속 기록 후 충돌',journal.length===1&&journal[0].result==='unverified'&&child.exitCode===17);
 await start(false);
 check('충돌·재시작 후 재게시 차단',(await api('/api/publish',payload)).http===409);
 const success=await api('/api/publish',{...payload,id:'DDDDDDDDDDD'});
 const status=await api('/api/status');
 check('성공 기록 1건과 불확실 기록 1건 유지',success.ok===true&&status.used===1&&status.remaining===8&&status.logs.length===2);
}catch(e){console.log('TEST_ERROR',e.message);failed++;}
finally{
 await stop();const resolved=path.resolve(tmp);if(resolved.startsWith(path.join(root,'screenshots')+path.sep)){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:100});}catch{console.log('Fixture retained under screenshots for inspection');}}
 console.log('PUBLISH_SAFETY_FAILURES='+failed);if(failed)process.exitCode=1;
}

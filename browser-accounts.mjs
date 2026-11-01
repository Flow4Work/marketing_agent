import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {randomUUID} from 'node:crypto';

const base=path.dirname(fileURLToPath(import.meta.url));
export const accounts=[
 {name:'유튜브1',account:'OwnerBe',directory:'Profile 8',mcp:'playwright_ownerbe'},
 {name:'유튜브2',account:'LOL.NEW',directory:'Profile 11',mcp:'playwright_lol_new_spark'},
 {name:'유튜브3',account:'Issuezip',directory:'Profile 5',mcp:'playwright_issuezip'}
];
const live=new Map(),opening=new Map(),diagnostics=new Map();
const fail=message=>Object.assign(new Error(message),{status:503});
const read=p=>{try{return JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));}catch{return {};}};
export function accountStatus(name){return {...accounts.find(a=>a.name===name),...diagnostics.get(name),connected:live.has(name)};}

function rpc(args,env){
 const child=spawn(process.execPath,[path.join(base,'node_modules','@playwright','mcp','cli.js'),...args],{cwd:base,env:{...process.env,...env,DEBUG:''},windowsHide:true,stdio:['pipe','pipe','pipe']});
 let seq=0,buffer='';const pending=new Map(),closed=new Set();
 const stop=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(fail('MCP 연결이 종료됐습니다.'));}pending.clear();child.stdin.end();child.kill();};
 child.on('error',stop);child.stdin.on('error',()=>{});child.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(fail('MCP 프로세스가 종료됐습니다.'));}pending.clear();for(const fn of closed)fn();});
 child.stderr.resume();
 child.stdout.on('data',chunk=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let m;try{m=JSON.parse(line);}catch{continue;}const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(fail('MCP 요청 실패: '+m.error.message)):p.resolve(m.result);}}});
 const request=(method,params={},timeout=15000)=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(fail('MCP '+method+' 시간 초과'));},timeout);pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});
 return {request,notify:method=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method})+'\n'),stop,onClose:fn=>closed.add(fn)};
}

// MCP owns its CDP connection; a second CDP client is rejected by its relay.
// Keep all actions on the MCP connection, with one dedicated app page per probe.
function remoteContext(client,entryUrl){
 let entryAvailable=!!entryUrl;
 const run=async code=>{
  const result=await client.request('tools/call',{name:'browser_run_code_unsafe',arguments:{code}},90000);
  const text=(result.content||[]).filter(x=>x.type==='text').map(x=>x.text).join('\n');
  if(result.isError){if(/Extension disconnected|Browser.*closed|Target.*closed|not connected/i.test(text))client.stop();throw fail(text.split('### Ran')[0].slice(0,700));}
  const body=text.match(/### Result\s*\n([\s\S]*?)(?=\n### |$)/)?.[1]?.trim();
  if(!body||body==='undefined')return undefined;
  try{return JSON.parse(body);}catch{throw fail('MCP 실행 결과 형식을 확인할 수 없습니다.');}
 };
 return {on(event,fn){if(event==='close')client.onClose(fn);},async newPage(initialUrl,options){
  const useEntry=entryAvailable&&initialUrl===entryUrl;entryAvailable=false;
  const id=randomUUID();await run(`async(page)=>{const p=${useEntry?'page':"page.url()==='about:blank'&&!page.__unmyeongId?page:await page.context().newPage()"};p.__unmyeongId=${JSON.stringify(id)};${initialUrl&&!useEntry?`await p.goto(${JSON.stringify(initialUrl)},${JSON.stringify(options)});`:''}return true;}`);
  const invoke=expr=>run(`async(page)=>{const p=page.context().pages().find(p=>p.__unmyeongId===${JSON.stringify(id)});if(!p)throw Error('App page closed');return ${expr};}`);
  const locator=expr=>{
   const obj={first:()=>locator(expr+'.first()')};
   for(const method of ['waitFor','isVisible','isEnabled','click','innerText','pressSequentially','scrollIntoViewIfNeeded'])obj[method]=(...args)=>invoke(`await ${expr}.${method}(${args.map(a=>JSON.stringify(a)).join(',')})`);
   obj.evaluateAll=(fn,arg)=>invoke(`await ${expr}.evaluateAll((${fn.toString()}),${JSON.stringify(arg)})`);
   return obj;
  };
  return {
   locator:s=>locator(`p.locator(${JSON.stringify(s)})`),
   goto:(url,opts)=>invoke(`(await p.goto(${JSON.stringify(url)},${JSON.stringify(opts)}),true)`),
   close:()=>invoke('(await p.close(),true)'),
   waitForFunction:(fn,arg,opts)=>invoke(`(await p.waitForFunction((${fn.toString()}),${JSON.stringify(arg)},${JSON.stringify(opts)}),true)`),
   screenshot:async opts=>{const b64=await invoke(`(await p.screenshot()).toString('base64')`);if(opts?.path)fs.writeFileSync(opts.path,Buffer.from(b64,'base64'));}
  };
 }};
}

export async function connectAccount(name,initialUrl){
 if(live.has(name))return live.get(name).context;
 if(opening.has(name))return opening.get(name);
 const task=connect(name,initialUrl);opening.set(name,task);try{return await task;}finally{opening.delete(name);}
}
async function connect(name,initialUrl){
 const account=accounts.find(a=>a.name===name);if(!account)throw fail('등록되지 않은 계정입니다.');
 const local=read(path.join(base,'data','browser-connections.json'));
 const existing=read(path.join(process.env.USERPROFILE||'','.config','opencode','opencode.jsonc')).mcp?.[account.mcp];
 const userDataDir=local.userDataDir||path.join(process.env.LOCALAPPDATA||'','Google','Chrome','User Data');
 if(!fs.existsSync(path.join(userDataDir,account.directory,'Preferences')))throw fail(account.directory+' 기존 프로필을 찾을 수 없습니다. 새 프로필을 만들지 않았습니다.');
 // Only attach to an explicitly configured loopback CDP endpoint. Never launch a
 // debug instance with the real profile or copy its cookies into .profiles.
 const cdp=local.accounts?.[name]?.cdpEndpoint;
 let client,browser;
 try{
  if(cdp){
   const u=new URL(cdp);if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||!['http:','ws:'].includes(u.protocol))throw fail('CDP 대체 연결은 로컬 주소만 허용합니다.');
   browser=await chromium.connectOverCDP(cdp,{timeout:12000});
  }else{
   const token=local.accounts?.[name]?.extensionToken||existing?.environment?.PLAYWRIGHT_MCP_EXTENSION_TOKEN;
   // Missing token otherwise waits indefinitely in upstream MCP. Stop locally.
   if(!token)throw fail(account.account+' 확장 연결 토큰이 없습니다. 해당 프로필의 Playwright Extension 연결 승인이 필요합니다.');
   client=rpc(['--extension','--profile-dir-name='+account.directory,'--user-data-dir='+userDataDir],{PLAYWRIGHT_MCP_EXTENSION_TOKEN:token});
   await client.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'UNMYEONG STUDIO · '+account.account,version:'1.0.0'}});
   client.notify('notifications/initialized');
   const tabs=await client.request('tools/call',initialUrl?{name:'browser_navigate',arguments:{url:initialUrl}}:{name:'browser_tabs',arguments:{action:'list'}},40000);
   if(tabs.isError){const detail=(tabs.content||[]).filter(x=>x.type==='text').map(x=>x.text).join(' ').split('### Ran')[0].replace(/token=[^\s&]+/gi,'token=[redacted]').slice(0,500);throw fail('계정 브라우저 연결 실패: '+detail);}
   const tools=await client.request('tools/list');
   if(!tools.tools.some(t=>t.name==='browser_run_code_unsafe'))throw fail('MCP에 브라우저 실행 도구가 없습니다.');
   const context=remoteContext(client,initialUrl);
   live.set(name,{context,client});diagnostics.set(name,{transport:'mcp-extension',error:null});
   client.onClose(()=>live.delete(name));
   return context;
  }
  const context=browser.contexts()[0];if(!context)throw fail('연결된 브라우저 컨텍스트가 없습니다.');
  live.set(name,{context,browser,client});diagnostics.set(name,{transport:cdp?'cdp':'mcp-extension',error:null});
  browser.once('disconnected',()=>{live.delete(name);client?.stop();});
  return context;
 }catch(e){client?.stop();diagnostics.set(name,{transport:cdp?'cdp':'mcp-extension',error:e.message});throw e;}
}
export function disconnectAccounts(){for(const {client} of live.values())client?.stop();live.clear();}

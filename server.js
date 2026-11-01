
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fetchTranscript } from 'youtube-transcript';
import {captureFailureDashboard} from './failure-capture.mjs';
import { analyzeVideoComment } from './comment-analyzer.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const BASE=path.dirname(fileURLToPath(import.meta.url));
const WEB=path.join(BASE,'public'),DATA=path.join(BASE,'data'),PROFILE=path.join(BASE,'.profiles'),SHOTS=path.join(BASE,'screenshots');
for(const d of [DATA,PROFILE,SHOTS])fs.mkdirSync(d,{recursive:true});
try{for(const l of fs.readFileSync(path.join(BASE,'.env'),'utf8').split(/\r?\n/)){const m=l.match(/^([A-Z_]+)=(.*)$/);if(m&&!process.env[m[1]])process.env[m[1]]=m[2];}}catch{}
const PORT=Number(process.env.PORT)||3800;
const ZAI_MODEL='glm-5.3-flash';
const ZAI_BACKUP_MODEL='glm-5.3';
const FALLBACK_MODEL='nvidia/nemotron-3-ultra-550b-a55b:free';
const configFile=path.join(DATA,'settings.json'),logFile=path.join(DATA,'activity.json');
const read=(p,def)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'));}catch{return def;}};
const write=(p,v)=>{const tmp=p+'.'+process.pid+'.tmp',fd=fs.openSync(tmp,'w');try{fs.writeFileSync(fd,JSON.stringify(v,null,2),'utf8');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,p);};
const cfg=()=>({...{dailyMax:10,youtubeKey:process.env.YOUTUBE_API_KEY||'',zaiKey:process.env.ZAI_API_KEY||process.env.ZHIPU_API_KEY||'',openrouterKey:process.env.OPENROUTER_API_KEY||''},...read(configFile,{})});
const logs=()=>read(logFile,[]);
const date=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const posted=()=>logs().filter(x=>x.result==='success'&&x.day===date());
const maybePosted=()=>logs().filter(x=>['success','unverified'].includes(x.result)&&x.day===date());
const names=['유튜브1','유튜브2','유튜브3'],contexts=new Map(),loginStates=new Map(),publishingIds=new Set();
const accountMap={'유튜브1':{account:'OwnerBe',directory:'Profile 8',mcp:'playwright_ownerbe'},'유튜브2':{account:'LOL.NEW',directory:'Profile 11',mcp:'playwright_lol_new_spark'},'유튜브3':{account:'Issuezip',directory:'Profile 5',mcp:'playwright_issuezip'}};
const connectionErrors=new Map(),profileOpening=new Map(),accountIdentity=new Map();
let publishProgress=null;
const idOf=s=>{const t=String(s||'').trim();if(/^[\w-]{11}$/.test(t))return t;try{const u=new URL(t);if(!['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname))return null;const id=u.hostname==='youtu.be'?u.pathname.slice(1):u.searchParams.get('v')||u.pathname.match(/\/(?:shorts|live|embed)\/([\w-]+)/)?.[1];return /^[\w-]{11}$/.test(id||'')?id:null;}catch{return null;}};
const thumb=id=>'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';
const durationSeconds=iso=>{const m=String(iso||'').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);return m?Number(m[1]||0)*86400+Number(m[2]||0)*3600+Number(m[3]||0)*60+Number(m[4]||0):0;};
const clean=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&#x27;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();
const failure=(message,status=400)=>Object.assign(new Error(message),{status});
const send=(res,code,data)=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data));};
async function fetchText(url,options={}){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),options.timeoutMs||16000);
 try{const r=await fetch(url,{...options,signal:c.signal,headers:{'user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36','accept-language':'ko-KR,ko;q=0.9',...options.headers}});if(!r.ok){let info='';if(options.errorDetails){try{const err=JSON.parse(await r.text());info=String(err.error?.message||err.msg||err.message||'').slice(0,240).replace(/[\r\n]/g,' ');}catch{}}throw Object.assign(failure('외부 서비스 HTTP '+r.status+(info?' · '+info:''),502),{externalStatus:r.status});}return await r.text();}finally{clearTimeout(timer);}
}
function jsonMarker(str,marker){
 const p=str.indexOf(marker);if(p<0)return null;const start=str.indexOf('{',p+marker.length);if(start<0)return null;
 let depth=0,quoted=false,esc=false;
 for(let i=start;i<str.length;i++){const c=str[i];if(quoted){if(esc)esc=false;else if(c==='\\')esc=true;else if(c==='"')quoted=false;}else{if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&!--depth){try{return JSON.parse(str.slice(start,i+1));}catch{return null;}}}}
 return null;
}
function collect(obj,key,out=[]){if(!obj||typeof obj!=='object'||out.length>1000)return out;if(obj[key])out.push(obj[key]);for(const v of Object.values(obj))if(typeof v==='object')collect(v,key,out);return out;}
const display=t=>t?.simpleText||t?.runs?.map(x=>x.text).join('')||'';
const substantialTitle=s=>clean(String(s||'').replace(/#[^\s#]+/g,' ').replace(/\s+/g,' ')).replace(/[^가-힣a-zA-Z0-9\s]/g,' ').trim();
const usableSearchResult=v=>{
 const t=String(v.title||''),topic=substantialTitle(t);
 if(topic.length<11)return false;
 if(/(?:실시간|LIVE\b|라이브\s?(?:방송|상담|타로|소통)|유튜브라이브|무료타로|타로라이브|방송중)/i.test(t))return false;
 if(/(?:채널\s?홍보|구독\s?이벤트|광고\s?문의)/.test(topic))return false;
 return true;
};
// Fetch recent matching uploads first; statistics support optional client sorting.
const countStat=v=>v===undefined||v===null?null:(Number.isFinite(Number(v))?Number(v):null);
async function searchVideos(query){
 const key=cfg().youtubeKey;
 if(key){
  const u=new URL('https://www.googleapis.com/youtube/v3/search');
  u.search=new URLSearchParams({part:'snippet',type:'video',maxResults:'50',order:'date',regionCode:'KR',relevanceLanguage:'ko',q:query,key}).toString();
  const o=JSON.parse(await fetchText(u.toString()));if(o.error)throw failure(o.error.message,502);
  const candidates=(o.items||[]).filter(x=>x.id?.videoId&&x.snippet?.liveBroadcastContent!=='live'&&x.snippet?.liveBroadcastContent!=='upcoming')
   .map(x=>({id:x.id.videoId,title:clean(x.snippet.title),channel:x.snippet.channelTitle,published:x.snippet.publishedAt.slice(0,10),publishedAt:x.snippet.publishedAt,thumbnail:x.snippet.thumbnails?.medium?.url||thumb(x.id.videoId),description:x.snippet.description}))
   .filter(usableSearchResult);
  if(!candidates.length)return [];
  const statsUrl='https://www.googleapis.com/youtube/v3/videos?'+new URLSearchParams({part:'statistics',id:candidates.map(v=>v.id).join(','),key});
  const stats=JSON.parse(await fetchText(statsUrl));if(stats.error)throw failure(stats.error.message,502);
  const counts=new Map((stats.items||[]).map(x=>[x.id,{viewCount:countStat(x.statistics?.viewCount),commentCount:countStat(x.statistics?.commentCount)}]));
  return candidates.filter(x=>counts.has(x.id)).map(v=>({
   ...v,...counts.get(v.id),
   views:counts.get(v.id).viewCount===null?null:counts.get(v.id).viewCount.toLocaleString('ko-KR')+'회',
   comments:counts.get(v.id).commentCount===null?null:counts.get(v.id).commentCount.toLocaleString('ko-KR')+'개'
  })).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).slice(0,30);
 }
 // Anonymous YouTube search cannot reliably expose public comment totals.
 // Never represent unknown counts as 0 or describe this fallback as a verified sort.
 const html=await fetchText('https://www.youtube.com/results?search_query='+encodeURIComponent(query)+'&sp=CAISAhAB');
 const o=jsonMarker(html,'var ytInitialData = ')||jsonMarker(html,'ytInitialData = ');
 const rs=collect(o,'videoRenderer').map(x=>({id:x.videoId,title:display(x.title),channel:display(x.ownerText)||display(x.longBylineText),published:display(x.publishedTimeText)||'날짜 미확인',views:display(x.viewCountText),thumbnail:x.thumbnail?.thumbnails?.at(-1)?.url||thumb(x.videoId),viewCount:null,commentCount:null})).filter(x=>x.id);
 const result=[...new Map(rs.map(x=>[x.id,x])).values()].filter(usableSearchResult).slice(0,30);
 if(!result.length)throw failure('영상 검색을 가져올 수 없습니다. YouTube API 키를 설정하거나 영상 URL을 입력하세요.',503);
 return result;
}
async function risingVideos(query){
 const key=cfg().youtubeKey;
 if(!key)throw failure('상승 영상 탐색에는 YouTube Data API 키가 필요합니다. API 설정에서 연결해 주세요.',409);
 const after=new Date(Date.now()-7*86400000).toISOString();
 const searchUrl='https://www.googleapis.com/youtube/v3/search?'+new URLSearchParams({part:'snippet',type:'video',maxResults:'50',order:'date',regionCode:'KR',relevanceLanguage:'ko',q:query,publishedAfter:after,key});
 const results=JSON.parse(await fetchText(searchUrl));
 if(results.error)throw failure(results.error.message,502);
 const entries=(results.items||[]).filter(x=>x.id?.videoId);
 if(!entries.length)return [];
 const ids=entries.map(x=>x.id.videoId);
 const stats=JSON.parse(await fetchText('https://www.googleapis.com/youtube/v3/videos?'+new URLSearchParams({part:'statistics,snippet',id:ids.join(','),key})));
 if(stats.error)throw failure(stats.error.message,502);
 const now=Date.now();
 return (stats.items||[]).map(x=>{
  const views=Number(x.statistics?.viewCount||0),hours=Math.max((now-Date.parse(x.snippet.publishedAt))/3600000,0.25),vph=Math.floor(views/hours);
  return {id:x.id,title:clean(x.snippet.title),channel:x.snippet.channelTitle,published:x.snippet.publishedAt.slice(0,10),publishedAt:x.snippet.publishedAt,thumbnail:x.snippet.thumbnails?.medium?.url||thumb(x.id),views:views.toLocaleString('ko-KR')+'회',viewCount:views,commentCount:countStat(x.statistics?.commentCount),vph,description:x.snippet.description};
 }).filter(x=>{const n=Number(x.views.replace(/\D/g,''));return n>=1000&&n<=5000&&x.vph>=150;}).sort((a,b)=>b.vph-a.vph).slice(0,18);
}
// YouTube's legacy timedtext URL can return HTTP 200 with an empty response.
// The maintained library uses the newer player route; cache the verified results
// so regeneration doesn't re-download a long video transcript.
const transcriptTasks=new Map();
async function verifiedTranscript(id){
 const cached=transcriptTasks.get(id);
 if(cached && (cached.until===Infinity || cached.until>Date.now()))return cached.task;
 const entry={until:Infinity,task:null};
 entry.task=(async()=>{
  let result;
  try{
   const signal=AbortSignal.timeout(20000);
   const segments=await fetchTranscript(id,{fetch:(url,options)=>fetch(url,{...options,signal})});
   const content=clean((segments||[]).map(x=>x.text||'').join(' ')).slice(0,28000);
   result={text:content,status:content.length>=30?'available':'unavailable',segments:segments.length};
  }catch(e){
   result={text:'',status:/Disabled|Unavailable|NotFound|NotAvailable/i.test(e.name||'')?'unavailable':'blocked',segments:0};
  }
  // A temporary caption failure must not poison future selections indefinitely.
  entry.until=Date.now()+(result.text?30*60*1000:20*1000);
  return result;
 })();
 transcriptTasks.set(id,entry);
 if(transcriptTasks.size>100)transcriptTasks.delete(transcriptTasks.keys().next().value);
 return entry.task;
}
const runFile=promisify(execFile);
const mediaTasks=new Map();
async function shortInsight(id){
 if(mediaTasks.has(id))return mediaTasks.get(id);
 const task=(async()=>{
  const python=path.join(BASE,'.asr-venv','Scripts','python.exe');
  if(!fs.existsSync(python))return {screenText:'',speechText:'',method:'unavailable'};
  try{
   const {stdout}=await runFile(python,[path.join(BASE,'short-media.py'),id],{
    cwd:BASE,windowsHide:true,timeout:60000,maxBuffer:128000,
    env:{...process.env,PYTHONIOENCODING:'utf-8'}
   });
   const out=JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
   return {screenText:clean(out.screenText||''),speechText:clean(out.speechText||''),method:out.method||'unavailable'};
  }catch(e){console.warn('[SHORT]',id,e.code||e.message);return {screenText:'',speechText:'',method:'unavailable'};}
 })();
 mediaTasks.set(id,task);
 if(mediaTasks.size>60)mediaTasks.delete(mediaTasks.keys().next().value);
 return task;
}
async function detail(id){
 if(!id)throw failure('YouTube 주소가 올바르지 않습니다.');
 const result={id,title:'',channel:'',description:'',transcript:'',comments:[],thumbnail:thumb(id),captionStatus:'unavailable',captionSegments:0,screenText:'',transcriptSource:'none'};
 const key=cfg().youtubeKey;
 const [oembed,watch,captions,comments,metadata]=await Promise.allSettled([
  fetchText('https://www.youtube.com/oembed?url='+encodeURIComponent('https://www.youtube.com/watch?v='+id)+'&format=json').then(JSON.parse),
  fetchText('https://www.youtube.com/watch?v='+id+'&hl=ko'),
  verifiedTranscript(id),
  key?fetchText('https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&maxResults=10&order=relevance&videoId='+id+'&key='+encodeURIComponent(key)).then(JSON.parse):Promise.resolve(null),
  key?fetchText('https://www.googleapis.com/youtube/v3/videos?'+new URLSearchParams({part:'snippet,contentDetails',id,key})).then(JSON.parse):Promise.resolve(null)
 ]);
 if(oembed.status==='fulfilled'){result.title=oembed.value.title||'';result.channel=oembed.value.author_name||'';}
 let tracks=[],duration=0;
 if(metadata.status==='fulfilled'&&metadata.value?.items?.[0]){
  const item=metadata.value.items[0],info=item.snippet||{};
  result.title=clean(info.title||result.title);result.channel=clean(info.channelTitle||result.channel);
  result.description=String(info.description||result.description);
  duration=durationSeconds(item.contentDetails?.duration);
 }
 if(watch.status==='fulfilled'){
  const player=jsonMarker(watch.value,'var ytInitialPlayerResponse = ')||jsonMarker(watch.value,'ytInitialPlayerResponse = ');
  const v=player?.videoDetails;
  if(v){result.title=v.title||result.title;result.channel=v.author||result.channel;result.description=v.shortDescription||result.description;duration=Number(v.lengthSeconds||0)||duration;}
  tracks=player?.captions?.playerCaptionsTracklistRenderer?.captionTracks||[];
 }
 if(captions.status==='fulfilled'){
  result.transcript=captions.value.text;result.captionStatus=captions.value.status;result.captionSegments=captions.value.segments;
 }
 // Legacy fallback only when the modern extraction fails and a track is listed.
 if(!result.transcript&&tracks.length){
  const tr=tracks.find(x=>x.languageCode==='ko')||tracks[0];
  try{
   const response=await fetchText(tr.baseUrl+'&fmt=json3',{timeoutMs:8000});
   if(response.trim()){
    const c=JSON.parse(response);
    result.transcript=clean((c.events||[]).flatMap(x=>x.segs||[]).map(x=>x.utf8||'').join(' ')).slice(0,28000);
    if(result.transcript){result.captionStatus='available';result.captionSegments=(c.events||[]).length;}
   }
  }catch{}
  if(!result.transcript)result.captionStatus='blocked';
 }
 if(result.transcript)result.transcriptSource='caption';
 const cachedShort=fs.existsSync(path.join(DATA,'short-insights',id+'.json'));
 if(!result.transcript&&((duration>0&&duration<=180)||cachedShort)){
  const media=await shortInsight(id);
  const onScreen=String(media.screenText||'');
  const readable=(onScreen.match(/[가-힣]{2,}|[A-Za-z]{3,}|\d+/g)||[]).join(' ');
  result.screenText=readable.length>=45?readable.slice(0,2600):'';
  if(media.speechText){
   result.transcript=media.speechText;
   result.transcriptSource='speech';
   result.captionStatus='speech';
  }else if(result.screenText){result.captionStatus='screen';result.transcriptSource='screen';}
 }
 if(comments.status==='fulfilled'&&comments.value)result.comments=(comments.value.items||[]).map(x=>clean(x.snippet?.topLevelComment?.snippet?.textDisplay)).filter(Boolean);
 if(!result.title)throw failure('공개 영상 정보를 확인하지 못했습니다. 다른 영상 URL을 시도해 주세요.',404);
 return result;
}
function anchorPassages(transcript){
 const text=clean(transcript).slice(0,28000);
 if(!text)return [];
 const terms=/(이별|헤어|바람|재회|연락|남자\s?친구|여자\s?친구|연인|사귀|소개팅|짝사랑|고백|결혼|남편|아내|마음|사랑|연애|상대방|사연|후회|썸|breakup|broke up|relationship|boyfriend|girlfriend|cheating|marriage|dating|love|partner)/gi;
 const choices=[];
 for(let start=0;start<text.length;start+=170){
  const quote=clean(text.slice(start,start+230));
  if(quote.length<50)continue;
  const hits=quote.match(terms)||[];
  const strong=hits.filter(x=>/이별|헤어|바람|재회|남자|여자|사귀|결혼|고백|후회|짝사랑/.test(x)).length;
  if(hits.length)choices.push({start,quote,score:strong*4+hits.length});
 }
 const selected=choices.sort((a,b)=>b.score-a.score||a.start-b.start).slice(0,8);
 if(!selected.length&&text.length>=30){for(let start=0;start<Math.min(text.length,560);start+=210){selected.push({start,quote:clean(text.slice(start,start+245))});}}
 return selected.sort((a,b)=>a.start-b.start).map((x,i)=>({id:'S'+(i+1),quote:x.quote})).filter(x=>x.quote.length>=30);
}
function descriptionPassages(description){
 const raw=String(description||'').replace(/https?:\/\/\S+/g,' ').split(/\r?\n|(?<=[.!?。])\s+/).map(x=>clean(x).slice(0,220));
 const terms=/(연애|이별|헤어|바람|재회|연락|남친|여친|남자|여자|사귀|소개팅|짝사랑|고백|결혼|마음|사랑|관계|썸|질투|좋아하는|생각하|생각하고|그 사람|상대방|고민|궁합|인연|친구|만남|사람들의|테이블|말 거|합석|술자리|번호|거절|호감|관심|만남|데이트|질문|칭찬)/;
 const lines=[...new Set(raw.filter(x=>x.length>=10&&x.length<=240&&terms.test(x)&&
  !/^(https?:|www\.|#|@|📱|🔮|💕|💌|📝|📖|구독|좋아요|문의|설치|광고|협찬)/.test(x)))];
 return lines.slice(0,10).map((quote,i)=>({id:'D'+(i+1),quote,source:'description'}));
}
function groundingPassages(v){
 const caption=anchorPassages(v.transcript||'').map(x=>({...x,source:v.transcriptSource==='speech'?'speech':'caption'}));
 const description=descriptionPassages(v.description);
 const screen=clean(v.screenText||'');
 const screenOptions=screen.length>=45?[{id:'V1',quote:screen.slice(0,700),source:'screen'}]:[];
 const topic=substantialTitle(v.title||'');
 const topicSpecific=topic.length>=14&&!/(?:실시간|라이브|무료|홍보|타로|소통방송)/.test(topic)&&/(?:연애|이별|헤어|재회|연락|남자|여자|커플|궁합|고백|감정|마음|사랑|인연|질투|심리|소개팅|친구|테이블|만남|결혼|썸|연인)/.test(topic);
 const titles=topicSpecific?[{id:'T1',quote:topic.slice(0,220),source:'title'}]:[];
 return [...caption,...description,...screenOptions,...titles];
}
let analysisProgress=null;
async function analyze(v){
 const started=Date.now();
 return analyzeVideoComment(v,{cfg,fetchText,validate,groundingPassages,ZAI_MODEL,ZAI_BACKUP_MODEL,FALLBACK_MODEL,failure,onProgress:p=>{analysisProgress={id:v.id,started,...p};}});
}
function validate(s){
 const v=String(s||'').trim(),n=[...v].length;
 if(n<40||n>120)throw failure('40~120자 규칙 위반 ('+n+'자)');
 if((v.match(/운명원/g)||[]).length!==1)throw failure('운명원은 정확히 1회 포함되어야 합니다.');
 if(/https?:\/\/|www\.|#\w+/.test(v))throw failure('링크와 해시태그는 금지됩니다.');
 return v;
}
const track=v=>{const list=logs();list.push({day:date(),time:new Date().toISOString(),...v});write(logFile,list.slice(-1000));};
const status=()=>({day:date(),used:posted().length,max:cfg().dailyMax,remaining:Math.max(0,cfg().dailyMax-maybePosted().length),logs:logs().slice(-30).reverse(),profiles:names.map(name=>({name,...accountMap[name],active:contexts.has(name),login:loginStates.get(name)||'unchecked',identity:accountIdentity.get(name)||'',error:connectionErrors.get(name)||null,hasData:fs.existsSync(path.join(PROFILE,name)),transport:'existing-profile'})),progress:publishProgress,analysisProgress,keys:{youtube:!!cfg().youtubeKey,zai:!!cfg().zaiKey},provider:cfg().zaiKey?'zai':'openrouter',model:cfg().zaiKey?ZAI_MODEL:FALLBACK_MODEL});
async function openChrome(name,initialUrl){
 if(!names.includes(name))throw failure('프로필이 올바르지 않습니다.');
 if(contexts.has(name))return;
 if(profileOpening.has(name))return profileOpening.get(name);
 const task=(async()=>{
  try{
   const {connectAccount}=await import('./browser-accounts.mjs');
   const ctx=await connectAccount(name,initialUrl);
   contexts.set(name,ctx);connectionErrors.delete(name);
   ctx.on('close',()=>{contexts.delete(name);loginStates.delete(name);});
  }catch(e){connectionErrors.set(name,e.message);loginStates.set(name,'unknown');throw e;}
 })();
 profileOpening.set(name,task);try{await task;}finally{profileOpening.delete(name);}
}
async function publish(b,prepareOnly=false){
 const id=idOf(b.id),profile=String(b.profile||''),comment=validate(b.comment);
 if(!id)throw failure('영상 URL이 올바르지 않습니다.');
 if(!prepareOnly&&b.confirmed!==true)throw failure('게시 버튼을 통한 명시적인 게시 요청이 필요합니다.');
 if(!names.includes(profile))throw failure('등록되지 않은 크롬 프로필입니다.');
 if(publishingIds.size)throw failure('다른 게시 작업이 진행 중입니다. 중복 실행을 막았습니다.',409);
 if(logs().some(x=>x.id===id&&['success','unverified'].includes(x.result)))throw failure('이 영상은 게시 완료 또는 게시 여부 미확인 상태입니다. 자동으로 다시 게시할 수 없습니다.',409);
 if(maybePosted().length+publishingIds.size>=cfg().dailyMax)throw failure('오늘 게시 상한에 도달했습니다.',429);
 publishingIds.add(id);
 let page,submissionAttempted=false,attemptId;
 const finishAttempt=(result,reason='',screenshot='')=>{const entries=logs(),entry=entries.find(x=>x.attemptId===attemptId);if(entry){Object.assign(entry,{result,reason,screenshot});write(logFile,entries);}else{track({id,profile,comment,result,reason,screenshot});}};
 const stage=s=>{publishProgress={id,profile,stage:s,time:new Date().toISOString()};};
 const screenshot=async reason=>{
  const name='screenshots/error-'+Date.now()+'.png',output=path.join(BASE,name);
  if(page){try{await page.screenshot({path:output});return name;}catch{}}
  try{await captureFailureDashboard({port:PORT,path:output,id,profile,comment,reason,used:posted().length,max:cfg().dailyMax,uncertain:submissionAttempted});return name;}catch(e){console.warn('[CAPTURE]',e.message);return '';}
 };
 try{
  const targetUrl='https://www.youtube.com/watch?v='+id;
  stage('프로필 여는 중');
  await openChrome(profile,targetUrl);
  const ctx=contexts.get(profile);
  stage('영상 이동 중');
  // Navigate as part of page creation: no home-page or account-menu probe.
  page=await ctx.newPage(targetUrl,{waitUntil:'domcontentloaded',timeout:35000});
  // Direct CDP contexts use Playwright's newPage(), which ignores our URL args.
  if(typeof page.url==='function'&&page.url()!==targetUrl)await page.goto(targetUrl,{waitUntil:'domcontentloaded',timeout:35000});
  await page.locator('ytd-comments#comments').scrollIntoViewIfNeeded({timeout:20000});
  const field=page.locator('#simplebox-placeholder').first();
  await field.waitFor({state:'visible',timeout:15000});await field.click();
  const editor=page.locator('ytd-comment-simplebox-renderer #contenteditable-root').first();
  try{await editor.waitFor({state:'visible',timeout:12000});}catch{loginStates.set(profile,'unknown');throw failure('선택한 프로필에서 이 영상의 댓글 입력창을 열 수 없습니다. 로그인 상태와 댓글 허용 여부를 확인하세요.',409);}
  loginStates.set(profile,'logged_in');
  stage('한 글자씩 입력 중');
  await editor.click();await editor.pressSequentially(comment,{delay:68});
  const actual=(await editor.innerText()).trim();
  if(actual!==comment)throw failure('댓글 입력값 불일치: 게시하지 않았습니다.');
  if(prepareOnly){const shot='screenshots/prepared-'+Date.now()+'.png';await page.screenshot({path:path.join(BASE,shot)});stage('입력 확인 완료 · 실제 게시 승인 대기');return {ok:true,prepared:true,id,profile,comment,screenshot:shot,message:'한 글자씩 입력한 내용이 초안과 일치합니다. 게시 버튼은 누르지 않았습니다.'};}
  const exactCount=()=>page.locator('ytd-comment-thread-renderer #content-text').evaluateAll((els,expected)=>els.filter(el=>(el.textContent||'').trim()===expected).length,comment);
  const before=await exactCount();
  const submit=page.locator('ytd-comment-simplebox-renderer #submit-button button').first();
  await submit.waitFor({state:'visible',timeout:10000});
  if(!await submit.isEnabled())throw failure('게시 버튼이 비활성화되어 있습니다.');
  stage('게시 버튼 클릭 중');
  // Persist the uncertainty BEFORE the external click so a crash cannot cause
  // a second comment on restart. Success updates this same record below.
  attemptId=Date.now()+'-'+id;
  track({id,profile,comment,attemptId,result:'unverified',reason:'게시 클릭 직전 기록. 결과 확인 전 재게시 금지.'});
  submissionAttempted=true;
  await submit.click();
  stage('실제 댓글 목록 확인 중');
  const verified=await page.waitForFunction(({expected,before})=>[...document.querySelectorAll('ytd-comment-thread-renderer #content-text')].filter(el=>(el.textContent||'').trim()===expected).length>before,{expected:comment,before},{timeout:12000}).then(()=>true).catch(()=>false);
  if(!verified){
   const shot=await screenshot('게시 시도 후 결과를 확인하지 못했습니다.');finishAttempt('unverified','게시 시도 후 실제 댓글 목록에 새 댓글이 나타났는지 확인할 수 없습니다.',shot);
   stage('게시 여부 미확인');return {ok:false,unverified:true,message:'게시 여부가 불확실합니다. 자동 재게시하지 않고 직접 확인해야 합니다.'};
  }
  finishAttempt('success','실제 댓글 목록에서 신규 일치 댓글 확인');stage('게시 및 댓글 확인 완료');
  return {ok:true,message:'실제 댓글 목록에서 새 댓글을 확인했습니다.'};
 }catch(e){
  const result=submissionAttempted?'unverified':'failure',shot=await screenshot(e.message);
  if(submissionAttempted)finishAttempt(result,e.message,shot);else track({id,profile,comment,result,reason:e.message,screenshot:shot});
  stage(submissionAttempted?'게시 여부 미확인':'게시 실패');
  throw failure((submissionAttempted?'게시 여부 미확인 — 재게시 금지: ':'게시 이전 오류: ')+e.message,submissionAttempted?409:(e.status||502));
 }finally{if(prepareOnly&&page)await page.close().catch(()=>{});publishingIds.delete(id);}
}
const routes={
 'GET /api/health':()=>({ok:true,port:PORT,name:'UNMYEONG STUDIO'}),
 'GET /api/status':()=>status(),
 'GET /api/videos':async(_,url)=>({videos:await searchVideos((url.searchParams.get('q')||'연애 고민').slice(0,80))}),
 'GET /api/rising':async(_,url)=>({videos:await risingVideos((url.searchParams.get('q')||'연애').slice(0,80))}),
 'GET /api/video':async(_,url)=>({video:await detail(idOf(url.searchParams.get('id')))}),
 'POST /api/analyze':async b=>({analysis:await analyze(b.video||{},b.evidence||'')}),
 'POST /api/settings':b=>{const change={};for(const key of ['youtubeKey','zaiKey'])if(typeof b[key]==='string'&&b[key].trim())change[key]=b[key].trim();write(configFile,{...cfg(),...change});return status();},
 'POST /api/profile':async b=>{await openChrome(b.profile);return {ok:true,login:loginStates.get(b.profile)||'unchecked',identity:accountIdentity.get(b.profile)||'',message:b.profile+' 계정 연결 완료'};},
 'POST /api/prepare':async b=>await publish(b,true),
 'POST /api/publish':async b=>await publish(b)
};
http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost:'+PORT),origin=req.headers.origin;
 if(origin){try{const x=new URL(origin);if(!['localhost','127.0.0.1'].includes(x.hostname)||Number(x.port)!==PORT)return send(res,403,{error:'외부 Origin 거부'});}catch{return send(res,403,{error:'Origin 오류'});}}
 if(req.method==='POST'&&req.headers['content-type']?.split(';')[0]!=='application/json')return send(res,415,{error:'JSON 요청만 허용'});
 const action=routes[req.method+' '+u.pathname];
 if(action){try{let b={};if(req.method==='POST'){let s='';for await(const c of req){s+=c;if(s.length>125000)throw failure('입력 크기 초과',413);}b=JSON.parse(s||'{}');}return send(res,200,await action(b,u));}catch(e){console.error('[API]',e.message);return send(res,e.status||500,{error:e.message,...(e.attempts?{attempts:e.attempts}:{})});}}
 if(req.method!=='GET')return send(res,405,{error:'Method not allowed'});
 if(u.pathname.startsWith('/screenshots/')){const name=u.pathname.slice('/screenshots/'.length);if(!/^error-\d+\.png$/.test(name))return send(res,403,{error:'Forbidden'});try{const data=fs.readFileSync(path.join(SHOTS,name));res.writeHead(200,{'content-type':'image/png','cache-control':'no-store'});res.end(data);return;}catch{return send(res,404,{error:'Screenshot not found'});}}
 const file=u.pathname==='/'?'index.html':decodeURIComponent(u.pathname.slice(1)),p=path.resolve(WEB,file);
 if(!p.startsWith(WEB+path.sep))return send(res,403,{error:'Forbidden'});
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
 try{if(!fs.existsSync(p)||!fs.statSync(p).isFile())return send(res,404,{error:'Not found'});res.writeHead(200,{'content-type':mime[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(p).on('error',()=>res.destroy()).pipe(res);}catch{send(res,404,{error:'Not found'});}
}).listen(PORT,'127.0.0.1',()=>console.log('UNMYEONG STUDIO ready: http://localhost:'+PORT));

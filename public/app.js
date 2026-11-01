
const $=id=>document.getElementById(id);
const state={videos:[],video:null,pendingId:null,analysis:null,selectedProfile:'유튜브1',status:null,loading:false,publishing:false,discoveryMode:'search',videoCache:new Map()};
let workflowStage=1;
function renderWorkflow(){
 const draft=$('commentInput')?.value?.trim()||'';
 const count=[...draft].length;
 const valid=!!state.video&&!!state.analysis&&!state.analysis.needsEvidence&&count>=40&&count<=120&&(draft.match(/운명원/g)||[]).length===1&&!/https?:\/\/|www\.|#\w+/.test(draft);
 const complete={1:!!state.video,2:!!valid,3:!!state.lastPublishSuccess};
 document.querySelector('.workflow')?.setAttribute('data-workflow-stage',String(workflowStage));
 for(const [n,selector] of [[1,'.discovery'],[2,'.analysis'],[3,'.publish-panel']]){
  const el=document.querySelector('.workflow '+selector);
  if(!el)continue;
  const mode=workflowStage===n?'is-current':(n<workflowStage&&complete[n])?'is-complete':'is-upcoming';
  el.classList.remove('is-current','is-complete','is-upcoming');
  el.classList.add(mode);
  if(mode==='is-current')el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
 }
}
function focusWorkflow(stage){workflowStage=stage;renderWorkflow();}
const safe=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const call=async(url,body)=>{
 const opts=body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)};
 const timeout=url==='/api/analyze'?95000:url.startsWith('/api/video?')?100000:/^\/api\/(?:videos|rising)\?/.test(url)?35000:0;
 if(timeout)opts.signal=AbortSignal.timeout(timeout);
 try{const r=await fetch(url,opts);let data;try{data=await r.json();}catch{if(opts.signal?.aborted)throw Error('응답 시간이 초과됐습니다. 다시 시도해 주세요.');throw Error('서버 응답을 읽을 수 없습니다.');}if(!r.ok)throw Error(data.error||'요청에 실패했습니다.');return data;}
 catch(e){if(opts.signal?.aborted)throw Error('응답 시간이 초과됐습니다. 다시 시도해 주세요.');throw e;}
};
let toastTimer;
function toast(msg,error=false){const x=$('toast');x.textContent=msg;x.classList.toggle('error',error);x.classList.remove('hidden');clearTimeout(toastTimer);toastTimer=setTimeout(()=>x.classList.add('hidden'),error?4300:2700);}
function busy(btn,b,txt){btn.disabled=b;if(!btn.dataset.normal)btn.dataset.normal=btn.innerHTML;if(b)btn.innerHTML='<span class="loader" style="width:14px;height:14px"></span> '+safe(txt);else btn.innerHTML=btn.dataset.normal;}
const countText=()=>[...$('commentInput').value.trim()].length;
function validateDraft(){
 const text=$('commentInput').value.trim(),count=countText();
 $('charCount').innerHTML=count+' <span>/ 40–120</span>';
 $('charCount').classList.toggle('invalid',count!==0&&(count<40||count>120));
 const ok=!!state.video&&!!state.analysis&&!state.analysis.needsEvidence&&count>=40&&count<=120&&(text.match(/운명원/g)||[]).length===1&&!/https?:\/\/|www\.|#\w+/.test(text);
 $('publishBtn').disabled=!(ok&&!state.publishing);
 if(!state.publishing)$('publishBtn').textContent='댓글 게시하기';
 if(!state.publishing)$('executeStatus').textContent=ok?'게시 준비 완료':'대기';
 renderWorkflow();
 return ok;
}
function setAnalysis(obj){
 state.analysis=obj||null;
 const source=String(obj?.concern||'').trim();
 $('evidencePanel').hidden=!source||!!obj?.needsEvidence;
 $('evidenceHeading').textContent='영상 속 고민';
 $('sourceEvidence').textContent=source;
 $('sourceEvidence').title=source;
 $('commentInput').value=obj?.comment||'';
 if(!analysisCountdown){$('draftMarker').textContent='';$('draftMarker').hidden=true;}
 $('evidenceBadge').textContent=obj?.evidenceSource==='speech'?'음성 인식':obj?.evidenceSource==='caption'?'자막 확인':obj?.evidenceSource==='screen'?'화면 문구':obj?.evidenceSource==='description'?'영상 설명':obj?.evidenceSource==='title'?'영상 제목':obj?.needsEvidence?'근거 부족':'';
 $('analysisStatus').textContent=obj?(obj.needsEvidence?'근거 부족':obj.offlineFallback?'임시 초안':'댓글 완성'):'영상 선택 대기';
 const hint=obj?.needsEvidence?'영상에서 댓글에 필요한 구체적인 내용을 확인할 수 없습니다.':obj?.offlineFallback?'AI 연결 지연으로 자막 기반 임시 초안을 만들었습니다. 실제 내용을 확인하고 수정해 주세요.':obj?.evidenceSource==='screen'?'화면 글자는 자동 판독한 내용이므로 실제 영상과 비교해 주세요.':'';
 $('modelHint').textContent=hint;
 $('modelHint').classList.toggle('hidden',!hint);
 validateDraft();
}
async function updateStatus(){
 try{
  const s=await call('/api/status');state.status=s;
  $('metricCompleted').textContent=String(s.used);
  $('capacityBar').style.width=(s.remaining/s.max*100)+'%';
  $('todayLabel').textContent=s.day;
  $('keyDot').classList.toggle('ok',s.keys.youtube&&s.keys.zai);
  for(const key of ['youtube','zai'])$(key+'KeyConnected').textContent=s.keys[key]?'● 연결됨':'미연결';
  document.querySelectorAll('.profile').forEach(el=>el.classList.toggle('ready',s.profiles.some(p=>p.name===el.dataset.profile&&p.login==='logged_in')));
  const selected=s.profiles.find(p=>p.name===state.selectedProfile);
  for(const el of document.querySelectorAll('.profile')){const p=s.profiles.find(p=>p.name===el.dataset.profile);if(p)el.title=p.name+' 계정으로 게시';}
  renderLogs(s.logs);
  if(!state.publishing&&!state.lastPublishSuccess&&state.video){$('executeTitle').textContent=state.selectedProfile+' 선택됨';}
  validateDraft();
 }catch(e){$('agentStatus').textContent='연결 끊김';toast('서버 연결 실패: '+e.message,true);}
}
function renderLogs(list){
 list=(list||[]).filter(x=>x.result==='success');
 const tbody=$('activityBody');
 if(!list?.length){tbody.innerHTML='<tr><td colspan="5" class="no-logs">완료된 기록이 없습니다.</td></tr>';return;}
 tbody.innerHTML=list.map(x=>'<tr><td><span class="log-status '+safe(x.result)+'">'+safe(({success:'성공',failure:'실패',unverified:'확인 필요'})[x.result]||x.result)+'</span></td><td><a href="https://www.youtube.com/watch?v='+encodeURIComponent(x.id)+'" target="_blank" rel="noopener">'+safe(x.id)+'</a></td><td>'+safe(x.profile)+'</td><td class="comment-cell" title="'+safe(x.reason||x.comment)+'">'+safe(x.comment||x.reason||'')+(x.screenshot?' <a class="log-image" href="/'+encodeURI(x.screenshot)+'" target="_blank" rel="noopener">오류 캡처 보기 ↗</a>':'')+'</td><td>'+safe(new Date(x.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}))+'</td></tr>').join('');
}
function placeholder(heading,sub,loading=false){
 $('videoList').innerHTML='<div class="blank-state">'+(loading?'<div class="loader"></div>':'')+'<b>'+safe(heading)+'</b><small>'+safe(sub)+'</small></div>';
}
function renderVideos(){
 if(state.loading)return;
 $('videoCount').textContent=state.videos.length;
 if(!state.videos.length){placeholder('검색된 영상이 없습니다.','다른 키워드 또는 영상 URL을 입력하세요.');return;}
 const list=$('videoList'), scroll=list.scrollTop, selectedId=state.pendingId||state.video?.id;
 const sort=$('sortOrder').value;
 const metric=(v,k)=>typeof v[k]==='number'&&Number.isFinite(v[k])?v[k]:-1;
 const sorted=[...state.videos].sort((a,b)=>sort==='latest'
  ?(Date.parse(b.publishedAt||b.published)||0)-(Date.parse(a.publishedAt||a.published)||0)
  :sort==='views'
  ?metric(b,'viewCount')-metric(a,'viewCount')||metric(b,'commentCount')-metric(a,'commentCount')
  :metric(b,'commentCount')-metric(a,'commentCount')||metric(b,'viewCount')-metric(a,'viewCount'));
 list.innerHTML=sorted.map(v=>{
  const compact=n=>n>=100000000?(n/100000000).toLocaleString('ko-KR',{maximumFractionDigits:1})+'억':n>=10000?Math.floor(n/10000).toLocaleString('ko-KR')+'만':n.toLocaleString('ko-KR');
  const views=metric(v,'viewCount')>=0?'조회 '+compact(v.viewCount):(v.views?'조회 '+v.views:'');
  const comments=metric(v,'commentCount')>=0?'댓글 '+v.commentCount.toLocaleString('ko-KR'):'';
  const date=String(v.published||'게시일 확인 중').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$1.$2.$3');
  const engagement=[views,comments,...(typeof v.vph==='number'?['평균 '+v.vph.toLocaleString('ko-KR')+'회/시간']:[])].filter(Boolean);
  return '<button type="button" class="video-item '+(selectedId===v.id?'selected':'')+'" data-id="'+safe(v.id)+'" aria-pressed="'+(selectedId===v.id)+'" title="'+safe(v.title)+'"><img class="video-thumb" src="'+safe(v.thumbnail||'')+'" loading="lazy" alt=""><span class="video-meta"><strong class="video-title">'+safe(v.title)+'</strong><span class="video-info"><small class="video-channel" title="'+safe(v.channel)+'">'+safe(v.channel)+'</small><small class="video-date">'+safe(date)+'</small></span>'+(engagement.length?'<small class="video-engagement">'+engagement.map(x=>'<span>'+safe(x)+'</span>').join('')+'</small>':'')+'</span></button>';
 }).join('');
 list.scrollTop=scroll;
}
let discoveryRequest=0;
async function rising(){
 const request=++discoveryRequest;
 focusWorkflow(1);
 const q=$('searchQuery').value.trim()||'연애';
 state.loading=true;
 $('resultsLabel').innerHTML='상승 영상 <b id="videoCount">0</b>';
 const btn=$('searchBtn');busy(btn,true,'');
 placeholder('상승 초기 영상을 찾는 중','실제 누적 조회수와 게시 후 평균 시간당 조회수를 비교합니다.',true);
 $('sourceStatus').textContent='상승 영상 분석 중';
 try{
  const r=await call('/api/rising?q='+encodeURIComponent(q));
  if(request!==discoveryRequest)return;
  state.loading=false;state.videos=r.videos;state.discoveryMode='rising';
  $('resultsLabel').innerHTML='상승 영상 <b id="videoCount">'+r.videos.length+'</b>';
  renderVideos();
  $('sourceStatus').textContent=r.videos.length+'개 상승 영상 발견';
  if(!r.videos.length)toast('현재 조건에 맞는 영상이 없습니다. 검색어를 변경해 보세요.');
 }catch(e){if(request!==discoveryRequest)return;state.loading=false;state.videos=[];renderVideos();placeholder('상승 영상 탐색이 필요합니다.',e.message);$('sourceStatus').textContent='검색 실패';toast(e.message,true);}
 finally{if(request===discoveryRequest){state.loading=false;busy(btn,false);}}
}
function discover(){return $('risingFilter').checked?rising():search();}
async function search(){
 const request=++discoveryRequest;
 focusWorkflow(1);
 const q=$('searchQuery').value.trim();if(!q){state.loading=false;busy($('searchBtn'),false);return toast('검색어를 입력해 주세요.',true);}
 state.loading=true;
 $('resultsLabel').innerHTML='검색 결과 <b id="videoCount">0</b>';
 busy($('searchBtn'),true,'');
 placeholder('영상을 검색하고 있습니다.','조회수와 댓글 수 확인 중',true);
 $('sourceStatus').textContent='검색 중';
 try{const r=await call('/api/videos?q='+encodeURIComponent(q));if(request!==discoveryRequest)return;state.loading=false;state.videos=r.videos;state.discoveryMode='search';state.pendingId=null;$('videoList').scrollTop=0;const hasStats=r.videos.some(v=>typeof v.commentCount==='number'||typeof v.viewCount==='number');$('sortOrder').disabled=false;$('sortOrder').title=hasStats?'최신순 또는 실제 YouTube 통계 기준 정렬':'YouTube가 반환한 최신 검색 순서';renderVideos();$('sourceStatus').textContent=r.videos.length+'개 검색됨'+(hasStats?'':' · 통계 미확인');if(!r.videos.length)toast('검색 결과가 없습니다.',true);}
 catch(e){if(request!==discoveryRequest)return;state.loading=false;state.videos=[];renderVideos();placeholder('검색 연결이 필요합니다.',e.message);$('sourceStatus').textContent='검색 실패';toast(e.message,true);}
 finally{if(request===discoveryRequest){state.loading=false;busy($('searchBtn'),false);}}
}
let selectToken=0;
async function choose(id){
 if(!id)return;
 focusWorkflow(2);
 state.lastPublishSuccess=false;
 $('viewPostedComment').hidden=true;
 state.video=null;
 state.pendingId=id;
 for(const btn of $('videoList').querySelectorAll('.video-item')){const active=btn.dataset.id===id;btn.classList.toggle('selected',active);btn.setAttribute('aria-pressed',String(active));}
 const token=++selectToken;
 $('chosenVideo').className='chosen-video empty-choice';
 $('chosenVideo').innerHTML='<span>영상 확인 중</span>';
 $('analysisProgress').classList.add('hidden');
 stopDraftCountdown();
 analysisRequest++;
 busy($('analyzeBtn'),false);
 $('analyzeBtn').dataset.normal='↻ 다른 댓글 생성';
 $('analyzeBtn').textContent='↻ 다른 댓글 생성';
 toast('영상 내용을 확인하고 있습니다.');
 setAnalysis(null);
 $('analysisStatus').textContent='영상 확인 중';
 $('analysisProgressText').textContent='영상 내용을 확인하고 있습니다.';
 $('analysisProgress').dataset.state='loading';
 $('analysisProgress').classList.remove('hidden');
 $('analyzeBtn').disabled=true;
 startDraftCountdown('영상 확인 중');
 try{
  const cached=state.videoCache.get(id);
  const r=(cached?.video?.transcript||cached?.video?.screenText)?cached:await call('/api/video?id='+encodeURIComponent(id));
  if(r.video?.transcript||r.video?.screenText)state.videoCache.set(id,r);
  else state.videoCache.delete(id);
  if(token!==selectToken)return;
  state.pendingId=null;
  state.video=r.video;
  renderWorkflow();
  const v=state.videos.find(x=>x.id===id);
  if(v)state.video={...v,...r.video};
  $('chosenVideo').className='chosen-video filled';
  $('chosenVideo').innerHTML='<img class="chosen-thumb" src="'+safe(state.video.thumbnail)+'" alt=""><div><strong title="'+safe(state.video.title)+'">'+safe(state.video.title)+'</strong><small>'+safe(state.video.channel)+'</small></div>';
  stopDraftCountdown();
  $('analyzeBtn').disabled=false;
  $('sourceStatus').textContent='선택 완료';
  renderVideos();
  $('analysisStatus').textContent='댓글 작성 중';

  await analyzeVideo(token);
 }catch(e){if(token!==selectToken)return;stopDraftCountdown('영상 확인 실패');state.pendingId=null;state.video=null;$('chosenVideo').innerHTML='<span class="chosen-icon">!</span><span>'+safe(e.message)+'</span>';$('analysisStatus').textContent='불러오기 실패';$('analysisProgress').dataset.state='error';$('analysisProgressText').textContent='영상 정보 불러오기 실패 · 다른 영상이나 링크를 선택해 주세요.';$('analysisProgress').classList.remove('hidden');toast(e.message,true);}
}
async function direct(){
 const url=$('directUrl').value.trim();if(!url)return toast('YouTube 영상 URL을 붙여넣어 주세요.',true);
 const btn=$('directBtn');busy(btn,true,'');
 try{
 const id=url.match(/(?:v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/)?.[1]||(/^[\w-]{11}$/.test(url)?url:null);
 if(!id)throw Error('올바른 YouTube 영상 주소를 입력해 주세요.');
 await choose(id);
 if(state.video&&!state.videos.some(x=>x.id===id))state.videos.unshift(state.video);
 renderVideos();
 }catch(e){toast(e.message,true);}finally{busy(btn,false);}
}
let analysisRequest=0;
let analysisCountdown=null;
const fmtDuration=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
function stopDraftCountdown(message=''){
 clearInterval(analysisCountdown);
 analysisCountdown=null;
 const marker=$('draftMarker');
 marker.textContent=message;
 marker.hidden=!message;
 marker.classList.remove('is-running');
 $('analyzeBtn').hidden=false;
}
function startDraftCountdown(phase='댓글 작성 중'){
 clearInterval(analysisCountdown);
 const began=Date.now();
 let deadline=began+(phase==='영상 확인 중'?100000:85000);
 const marker=$('draftMarker');
 marker.hidden=false;
 marker.classList.add('is-running');
 $('analyzeBtn').hidden=true;
 const tick=()=>{
  const left=Math.max(0,Math.ceil((deadline-Date.now())/1000));
  marker.textContent=left?'최대 '+left+'초 남음':'응답 확인 중';
 };
 tick();analysisCountdown=setInterval(async()=>{if(phase!=='영상 확인 중'){try{const r=await call('/api/status');if(r.analysisProgress?.id===state.video?.id&&r.analysisProgress.started>=began-1000)deadline=r.analysisProgress.deadline;}catch{}}tick();},1000);
 return began;
}
async function analyzeVideo(token=selectToken){
 if(!state.video)return toast('먼저 영상을 선택해 주세요.',true);
 if($('analyzeBtn').disabled)return;
 const local=++analysisRequest,v={...state.video};
 let terminalMessage='';
 setAnalysis(null);
 $('draftMarker').textContent='';
 $('evidenceBadge').textContent='';
 $('modelHint').textContent='';
 $('modelHint').classList.add('hidden');
 validateDraft();
 busy($('analyzeBtn'),true,'댓글 작성 중');
 startDraftCountdown('작성 중');
 $('analysisProgress').classList.remove('hidden');
 $('analysisProgress').dataset.state='loading';
 $('analysisStatus').textContent='댓글 생성 중';
 $('modelHint').classList.add('hidden');
 $('analysisProgressText').textContent='영상 속 고민과 댓글을 함께 정리하고 있습니다.';
 $('analysisProgress').classList.remove('hidden');
 $('agentStatus').textContent='분석 중';

 try{
  const r=await call('/api/analyze',{video:v,evidence:''});
  if(local!==analysisRequest||token!==selectToken)return;
  setAnalysis(r.analysis);
  if(r.analysis?.needsEvidence){terminalMessage='근거 부족';toast('영상 내용을 확인할 수 없어 댓글을 만들지 않았습니다.',true);}
  else{
   $('analyzeBtn').dataset.normal='↻ 다른 댓글 생성';
   focusWorkflow(3);
   toast(r.analysis?.offlineFallback?'자막 근거로 임시 초안을 작성했습니다. 내용을 확인해 주세요.':'댓글 초안이 완성됐습니다.');
  }
 }catch(e){
  if(local!==analysisRequest||token!==selectToken)return;
  toast('댓글 생성 실패: '+e.message,true);
  $('analysisStatus').textContent='생성 실패';
  terminalMessage='생성 실패';
  $('analysisProgress').dataset.state='error';
  $('analysisProgressText').textContent='댓글 생성 실패 · 다시 생성으로 재시도해 주세요.';
  $('modelHint').textContent=e.message;
  $('modelHint').classList.remove('hidden');
  $('evidenceBadge').textContent=v.transcript?'자막 확인 · 댓글 실패':'생성 실패';
  $('analyzeBtn').dataset.normal='다시 생성';
 }finally{
  if(local===analysisRequest){
   stopDraftCountdown();
   if($('analysisStatus').textContent==='댓글 완성'||$('analysisStatus').textContent==='임시 초안')$('analysisProgress').classList.add('hidden');
   else if($('analysisStatus').textContent==='근거 부족'){$('analysisProgress').dataset.state='error';$('analysisProgressText').textContent='고민을 정리할 만큼 충분한 영상 내용을 확인하지 못했습니다.';}
   busy($('analyzeBtn'),false);
   $('agentStatus').textContent='Ready';
   validateDraft();
  }
 }
}
async function publish(){
 focusWorkflow(3);
 if(!state.video||!validateDraft())return toast('영상 선택·발언 근거·댓글 규칙을 확인해 주세요.',true);
 state.publishing=true;$('viewPostedComment').hidden=true;validateDraft();busy($('publishBtn'),true,'크롬에서 실제 게시 중');
 $('agentStatus').textContent='게시 중';$('executeTitle').textContent='댓글 게시 중';$('executeStatus').textContent='프로필 여는 중';
 let finalStatus='게시 결과 확인 필요';
 const timer=setInterval(async()=>{
  try{const s=await call('/api/status');if(s.progress?.id===state.video?.id){$('executeStatus').textContent=s.progress.stage;$('executeTitle').textContent=s.progress.stage;}}catch{}
 },1000);
 try{
 const res=await call('/api/publish',{id:state.video.id,profile:state.selectedProfile,comment:$('commentInput').value.trim(),confirmed:true});
 if(res.ok){state.lastPublishSuccess=true;toast(res.message);$('executeTitle').textContent='게시 확인 완료';finalStatus='게시 확인 완료';}
 else {toast(res.message,true);$('executeTitle').textContent='게시 확인 필요';finalStatus='수동 확인 필요 · 재게시 금지';}
 if(res.ok||res.unverified){const link=$('viewPostedComment');link.href='https://www.youtube.com/watch?v='+encodeURIComponent(state.video.id);link.textContent=res.ok?'YouTube에서 댓글 보기 ↗':'YouTube에서 게시 여부 확인 ↗';link.hidden=false;}
 }catch(e){toast(e.message,true);const uncertain=e.message.includes('게시 여부 미확인');$('executeTitle').textContent=uncertain?'게시 여부 미확인':'게시 실패';finalStatus=uncertain?'수동 확인 필요 · 재게시 금지':'게시 이전 오류 기록';if(uncertain){const link=$('viewPostedComment');link.href='https://www.youtube.com/watch?v='+encodeURIComponent(state.video.id);link.textContent='YouTube에서 게시 여부 확인 ↗';link.hidden=false;}}
 finally{clearInterval(timer);state.publishing=false;busy($('publishBtn'),false);$('agentStatus').textContent='Ready';validateDraft();$('executeStatus').textContent=finalStatus;await updateStatus();}
}
function showView(view){
 const activity=view==='activity';
 $('workflowView').hidden=activity;
 $('activity').hidden=!activity;
 for(const [id,active] of [['tabWorkflow',!activity],['tabActivity',activity]]){
  const btn=$(id);btn.classList.toggle('active',active);btn.setAttribute('aria-selected',String(active));btn.tabIndex=active?0:-1;
 }
 if(activity)updateStatus();
}
function settings(open){$('settingsModal').classList.toggle('hidden',!open);}
async function saveSettings(){
 const btn=$('settingsSave');busy(btn,true,'저장 중');
 try{const b={};for(const key of ['youtubeKey','zaiKey'])if($(key).value.trim())b[key]=$(key).value.trim();await call('/api/settings',b);for(const key of ['youtubeKey','zaiKey'])$(key).value='';settings(false);toast('연결 설정이 로컬에 저장되었습니다.');await updateStatus();await discover();}
 catch(e){toast(e.message,true);}finally{busy(btn,false);}
}
function start(){
 if(new URLSearchParams(location.search).get('capture')==='1')return;
 $('videoList').addEventListener('click',e=>{const btn=e.target.closest('.video-item');if(btn&&$('videoList').contains(btn))choose(btn.dataset.id);});
 $('searchBtn').onclick=discover;$('searchQuery').addEventListener('keydown',e=>{if(e.key==='Enter')discover();});
 $('sortOrder').addEventListener('change',()=>{$('videoList').scrollTop=0;renderVideos();});
 $('risingFilter').addEventListener('change',()=>{validateDraft();discover();});
 $('directBtn').onclick=direct;$('directUrl').addEventListener('keydown',e=>{if(e.key==='Enter')direct();});
 $('analyzeBtn').onclick=()=>{focusWorkflow(2);analyzeVideo();};$('commentInput').addEventListener('focus',()=>focusWorkflow(2));$('commentInput').addEventListener('input',validateDraft);
 $('publishBtn').onclick=publish;
 document.querySelectorAll('.profile').forEach(el=>el.addEventListener('click',()=>{if(state.publishing)return;state.selectedProfile=el.dataset.profile;focusWorkflow(3);validateDraft();document.querySelectorAll('.profile').forEach(x=>x.classList.toggle('active',x===el));$('executeTitle').textContent='실행 대기';updateStatus();}));
 $('tabWorkflow').onclick=()=>showView('workflow');
 $('tabActivity').onclick=()=>showView('activity');
 $('settingsOpen').onclick=()=>settings(true);
 for(const id of ['settingsClose','settingsCancel'])$(id).onclick=()=>settings(false);
 $('settingsModal').addEventListener('click',e=>{if(e.target===$('settingsModal'))settings(false);});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')settings(false);});
 $('settingsSave').onclick=saveSettings;$('refreshActivity').onclick=updateStatus;
 focusWorkflow(1);
 updateStatus().then(discover);
}
document.addEventListener('DOMContentLoaded',start);

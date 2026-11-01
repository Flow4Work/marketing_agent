import {chromium} from 'playwright';

// Render only this app in an isolated, headless context. Never attach to an
// account profile or capture other windows when the account browser is absent.
export async function captureFailureDashboard({port,path,id,profile,comment,reason,used=0,max=10,uncertain=false}){
 let browser;
 try{
  browser=await chromium.launch({channel:'chrome',headless:true,timeout:5000});
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const origin='http://127.0.0.1:'+port;
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+'/?capture=1',{waitUntil:'domcontentloaded',timeout:5000});
  await page.evaluate(({id,profile,comment,reason,used,max,uncertain})=>{
   document.querySelector('#chosenVideo').textContent='https://www.youtube.com/watch?v='+id;
   document.querySelector('#commentInput').value=comment;
   document.querySelector('#charCount').textContent=[...comment].length+' / 40–120';
   document.querySelector('#metricCompleted').textContent=String(used);
   document.querySelector('.header-metrics small').textContent='/ '+max;
   document.querySelector('#analysisStatus').textContent=uncertain?'게시 여부 미확인':'게시 실패';
   document.querySelector('#executeStatus').textContent=profile;
   document.querySelector('#executeTitle').textContent=reason;
   document.querySelector('#publishBtn').disabled=true;
   document.querySelectorAll('.profile').forEach(el=>el.classList.toggle('active',el.dataset.profile===profile));
   document.querySelector('#analysisProgress').classList.remove('hidden');
   document.querySelector('#analysisProgress').dataset.state='error';
   document.querySelector('#analysisProgressText').textContent=uncertain?'게시 여부 미확인 · 중복 게시하지 말고 실제 댓글을 확인하세요.':'대시보드 실패 상태 캡처';
   document.querySelector('#videoList').textContent='실패 당시 선택 영상: '+id;
  },{id,profile,comment,reason,used,max,uncertain});
  await page.screenshot({path,fullPage:true,timeout:5000});
 }finally{await browser?.close();}
}

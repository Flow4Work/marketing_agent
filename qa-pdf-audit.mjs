import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true,channel:'chrome'});
for(const [width,height,name] of [[1440,900,'desktop'],[1366,768,'laptop'],[390,844,'mobile']]){
 const page=await browser.newPage({viewport:{width,height}});
 const errs=[];page.on('pageerror',e=>errs.push(e.message));
 await page.goto('http://127.0.0.1:3800/',{waitUntil:'domcontentloaded'});
 await page.waitForTimeout(1200);
 const info=await page.evaluate(()=>{
 const $=s=>document.querySelector(s),size=s=>getComputedStyle($(s)).fontSize;
 return {outerScroll:scrollY,pageWidth:document.documentElement.scrollWidth-innerWidth,innerScroll:$('.main').scrollHeight-$('.main').clientHeight,title:$('.header-title')?.textContent,hasEvidenceInput:!!$('#evidenceInput'),hasDirectInput:!!$('#directUrl'),hasRising:!!$('#risingBtn'),hasProfile3:!!$('[data-profile="유튜브3"]'),searchButton:$('#searchBtn')?.textContent,headerFont:size('.header-title'),headingFont:size('.panel-heading h2'),videoFont:size('.video-meta strong'),commentFont:size('#commentInput'),buttonFont:size('#publishBtn'),accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()};
 });
 console.log(name,JSON.stringify(info));
 if(name==='desktop'){
   await page.screenshot({path:'screenshots/qa-pdf-audit-desktop.png'});
   const v=await page.locator('.video-item').count();
   console.log('videos',v);
   if(v){await page.locator('.video-item').first().click();await page.waitForTimeout(1200);console.log('selected',JSON.stringify({title:await page.locator('#chosenVideo').innerText(),draft:await page.locator('#commentInput').inputValue(),status:await page.locator('#analysisStatus').innerText(),error:await page.locator('#toast').innerText()}));}
 }
 if(name==='mobile'){
   await page.evaluate(()=>document.querySelector('.main').scrollTop=1e9);
   console.log('mobile_bottom',await page.evaluate(()=>({bodyY:scrollY,mainY:document.querySelector('.main').scrollTop,visible:document.querySelector('.activity').getBoundingClientRect().top<innerHeight})));
 }
 console.log('errors',JSON.stringify(errs));
 await page.close();
}
await browser.close();
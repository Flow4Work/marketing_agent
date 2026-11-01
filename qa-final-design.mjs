import { chromium } from 'playwright';
const browser=await chromium.launch({headless:true,channel:'chrome'});
for(const [w,h,label] of [[1440,900,'desktop'],[1366,768,'laptop'],[390,844,'mobile']]){
 const page=await browser.newPage({viewport:{width:w,height:h}});
 const errors=[];page.on('pageerror',x=>errors.push(x.message));
 await page.goto('http://127.0.0.1:3800',{waitUntil:'domcontentloaded'});
 await page.waitForTimeout(700);
 const before=await page.evaluate(()=>{
  const m=document.querySelector('.main');
  return {title:document.title,theme:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),font:getComputedStyle(document.body).fontFamily,bodyFixed:getComputedStyle(document.body).position,rootOverX:document.documentElement.scrollWidth-innerWidth,headings:[...document.querySelectorAll('.step-card h2')].map(x=>x.textContent),mainOverflow:getComputedStyle(m).overflowY,mainScrollH:m.scrollHeight,mainClientH:m.clientHeight};
 });
 await page.evaluate(()=>window.scrollTo(0,500));
 const pageY=await page.evaluate(()=>scrollY);
 const settings=page.locator('#settingsOpen');
 await settings.click();
 const modal=await page.locator('#settingsModal').isVisible();
 await page.locator('#settingsClose').click();
 console.log(label,JSON.stringify({...before,pageY,modal,errors}));
 await page.close();
}
await browser.close();
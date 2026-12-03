// Real browser smoke/regression tests. Run via npm-installed Playwright.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import jsQR from 'jsqr';
const html=await readFile(new URL('../index.html',import.meta.url));
const portrait=await readFile(new URL('../royal-portrait.webp',import.meta.url));
const qrLibrary=await readFile(new URL('../vendor/qrcode.js',import.meta.url));
const three=await readFile(new URL('../node_modules/three/build/three.module.js',import.meta.url));
const files=new Map([['/',[html,'text/html']],['/index.html',[html,'text/html']],['/royal-portrait.webp',[portrait,'image/webp']],['/vendor/qrcode.js',[qrLibrary,'text/javascript']]]);
const server=createServer((req,res)=>{
 const hit=files.get(new URL(req.url,'http://localhost').pathname);
 if(!hit){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'Content-Type':hit[1]});res.end(hit[0]);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+'/';
let browser;
const failures=[];
async function prepare(context, fallback=false){
 await context.route('https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js',r=>fallback?r.abort():r.fulfill({status:200,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:three}));
 await context.route('https://fonts.googleapis.com/**',r=>r.abort());
 await context.route('https://fonts.gstatic.com/**',r=>r.abort());
 const page=await context.newPage();
 page.on('pageerror',e=>failures.push(e.message));
 return page;
}
async function assertReader(page){
 await page.locator('#reading[open]').waitFor({timeout:12000});
 const bounds=await page.locator('#reading').evaluate(el=>({w:el.offsetWidth,h:el.offsetHeight,vw:innerWidth,vh:innerHeight}));
 assert.ok(Math.abs(bounds.w/bounds.vw-.9)<.04,'90% viewport width');
 assert.ok(Math.abs(bounds.h/bounds.vh-.9)<.06,'90% viewport height');
}
try{
 browser=await chromium.launch({args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const desktop=await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true,reducedMotion:'reduce'});
 const page=await prepare(desktop);
 await page.goto(base);
 await page.locator('#royal-photo').waitFor({state:'visible'});
 await page.locator('#scene canvas').waitFor({state:'visible',timeout:15000});
 await page.waitForFunction(()=>document.querySelector('#scene canvas')?.width>0);
 await page.locator('#message').fill('Khâm thử!');
 await page.locator('input[value=black]').check();
 await page.locator('#personalize summary').click();
 await page.locator('#recipient-name').fill('Ái khanh');
 await page.locator('#sender-name').fill('Trẫm');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('imperial-scroll-draft-v1')||'{}').text==='Khâm thử!');
 await page.locator('#portrait-action').click();
 await assertReader(page);
 assert.match(await page.locator('#reading-text').innerText(),/Ái khanh/);
 assert.equal(await page.locator('#reading').evaluate(e=>e.style.getPropertyValue('--decree-ink')),'#fff0cc');
 const shortSize=await page.locator('#reading-text').evaluate(e=>parseFloat(getComputedStyle(e).fontSize));
 await page.locator('#reading-close').click();
 await page.locator('#message').fill('Chúc khanh luôn bình an và vạn sự như ý. '.repeat(6).slice(0,280));
 await page.locator('#portrait-action').click();
 await assertReader(page);
 const longSize=await page.locator('#reading-text').evaluate(e=>parseFloat(getComputedStyle(e).fontSize));
 assert.ok(shortSize>=longSize,'automatic typography');
 const download=page.waitForEvent('download');
 await page.locator('#reader-save').click();
 const image=await download;
 const png=await readFile(await image.path());
 assert.equal(png.subarray(1,4).toString(),'PNG');
 assert.equal(png.readUInt32BE(16),1600);
 await page.locator('#replay').click();
 await page.locator('#reading[open]').waitFor({timeout:12000});
 await page.locator('#reading-close').click();
 await page.locator('#show-qr').click();
 await page.locator('#qr-canvas').waitFor({state:'visible'});
 const pixels=await page.locator('#qr-canvas').evaluate(c=>({w:c.width,h:c.height,p:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)}));
 const decoded=jsQR(new Uint8ClampedArray(pixels.p),pixels.w,pixels.h);
 assert.ok(decoded?.data.startsWith(base+'#'),'QR decodes to link');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('imperial-scroll-draft-v1')||'{}').text===document.querySelector('#message').value);
 const saved=await page.evaluate(()=>localStorage.getItem('imperial-scroll-draft-v1'));
 await page.goto(decoded.data);
 await page.reload();
 await page.locator('#portrait-action').click();
 await assertReader(page);
 assert.match(await page.locator('#reading-text').innerText(),/Chúc khanh/);
 await page.locator('#reading-close').click();
 assert.equal(await page.evaluate(()=>localStorage.getItem('imperial-scroll-draft-v1')),saved,'receiver does not overwrite draft');
 await page.locator('#mode').click();
 assert.match(await page.locator('#message').inputValue(),/Chúc khanh/);
 await desktop.close();
 const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
 const phone=await prepare(mobile,true);
 await phone.goto(base+'#text='+encodeURIComponent('Chiếu chỉ trên điện thoại'));
 await phone.locator('#royal-photo').waitFor({state:'visible'});
 await phone.locator('#portrait-action').tap();
 await assertReader(phone);
 assert.match(await phone.locator('#reading-text').innerText(),/điện thoại/);
 await phone.locator('#reading-close').tap();
 await phone.locator('#portrait-action').tap();
 await assertReader(phone);
 await phone.setViewportSize({width:844,height:390});
 await assertReader(phone);
 await mobile.close();
 assert.deepEqual(failures,[],'uncaught JavaScript errors');
 console.log('PASS: WebGL desktop, mobile fallback/touch, typography, PNG, replay, QR decode, link and draft isolation.');
}finally{
 await browser?.close();
 await new Promise(resolve=>server.close(resolve));
}

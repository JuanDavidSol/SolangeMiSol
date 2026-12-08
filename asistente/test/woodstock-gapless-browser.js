'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(process.env.WOODSTOCK_PLAYWRIGHT||'playwright-core');
const root=path.resolve(__dirname,'../..');
const wav=(seconds,hz)=>{
 const rate=44100,n=seconds*rate,b=Buffer.alloc(44+n*2);
 b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(4000*Math.sin(i*2*Math.PI*hz/rate)),44+i*2);return b;
};
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname;
 if(name.startsWith('/api/')){res.writeHead(404);res.end('{}');return;}
 const target=path.resolve(root,'.'+name);
 if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.writeHead(404);res.end();return;}
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.json':'application/json'};
 res.setHeader('Content-Type',mime[path.extname(target)]||'application/octet-stream');fs.createReadStream(target).pipe(res);
});
(async()=>{
 let browser;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 const page=await browser.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 await page.addInitScript(()=>{
  for(const [k,v] of Object.entries({'woodstock-studio-gapless':'true','woodstock-studio-analysis':'false','woodstock-auto-identify':'false','woodstock-auto-upload':'false','woodstock-aurora-ui':'false','sonora-crossfade':'0','sonora-skipsilence':'false'}))localStorage.setItem(k,v);
  window.__starts=[];const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(when,offset,...rest){if(this.buffer&&this.buffer.duration>=3)window.__starts.push({when,offset:offset||0,duration:this.buffer.duration});return start.call(this,when,offset,...rest);};
 });
 await page.goto(origin+'/woodstock.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#studio-gapless')?.checked);
 await page.locator('#file-picker').setInputFiles([{name:'Gapless-a.wav',mimeType:'audio/wav',buffer:wav(4,440)},{name:'Gapless-b.wav',mimeType:'audio/wav',buffer:wav(5,550)}]);
 await page.locator('#sort-order').selectOption('name');
 await page.waitForFunction(()=>[...document.querySelectorAll('.track-duration')].map(e=>e.textContent).join(',')==='0:04,0:05');
 await page.getByRole('button',{name:'Reproducir Gapless-a.wav',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('#gapless-transport').hidden&&window.__starts.length>=2);
 const starts=await page.evaluate(()=>window.__starts.slice(0,2));
 assert.equal(starts[0].duration,4);assert.equal(starts[1].duration,5);
 assert(Math.abs(starts[1].when-starts[0].when-starts[0].duration)<1/44100,'next source must start on exact boundary');
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('gapless-b'),{},{timeout:12000});
 assert.equal(await page.locator('#gapless-transport').evaluate(e=>e.hidden),false);
 await page.locator('#toggle-play').click();const p=await page.locator('#gapless-position').inputValue();
 await page.waitForTimeout(350);assert.equal(await page.locator('#gapless-position').inputValue(),p);
 await page.locator('#gapless-position').evaluate(e=>{e.value='2';e.dispatchEvent(new Event('input',{bubbles:true}));});
 assert.equal(Number(await page.locator('#gapless-position').inputValue()),2);
 await page.locator('#toggle-play').click();await page.waitForFunction(()=>Number(document.querySelector('#gapless-position').value)>2.1);
 await page.locator('#studio-gapless').evaluate(e=>{e.checked=false;e.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.locator('#previous').click();await page.waitForFunction(()=>document.querySelector('#gapless-transport').hidden&&!document.querySelector('#audio-player').paused);
 await page.locator('#ai-dj-panel summary').click();
 await page.locator('#ai-dj-limit').fill('2');
 const now=await page.locator('#now-title').textContent();
 await page.locator('#ai-dj-build').click();
 await page.waitForFunction(()=>document.querySelectorAll('#ai-dj-output li').length===2);
 assert.equal(await page.locator('#now-title').textContent(),now);
 await page.locator('#ai-dj-save').click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('sonora-playlists')||'[]').some(p=>p.name.startsWith('AI DJ ')&&p.ids.length===2));
 assert.equal(await page.locator('#now-title').textContent(),now);
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('Chromium real AudioContext: library import, exact scheduled boundary, auto-next, pause, seek, resume and native fallback passed');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

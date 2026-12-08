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
  for(const [k,v] of Object.entries({'woodstock-studio-gapless':'false','woodstock-studio-smartmix':'true','woodstock-studio-analysis':'true','woodstock-studio-overlap':'false','woodstock-auto-identify':'false','woodstock-auto-upload':'false','woodstock-aurora-ui':'false','sonora-crossfade':'4','sonora-skipsilence':'false'}))localStorage.setItem(k,v);
  window.__mix=[];const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(when,offset,...rest){if(this.buffer&&this.buffer.duration>=3&&rest.length)window.__mix.push({when,offset,duration:rest[0]});return start.call(this,when,offset,...rest);};
 });
 await page.goto(origin+'/woodstock.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#studio-smartmix')?.checked);
 await page.locator('#file-picker').setInputFiles([{name:'Smart-a.wav',mimeType:'audio/wav',buffer:wav(14,440)},{name:'Smart-b.wav',mimeType:'audio/wav',buffer:wav(15,440)}]);
 await page.locator('#sort-order').selectOption('name');
 await page.waitForFunction(()=>[...document.querySelectorAll('.track-duration')].map(e=>e.textContent).join(',')==='0:14,0:15');
 await page.getByRole('button',{name:'Reproducir Smart-a.wav',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#smart-mix-status').textContent.startsWith('Próximo fundido:'),{},{timeout:12000});
 await page.waitForFunction(()=>window.__mix.length>0,{},{timeout:18000});
 const mix=await page.evaluate(()=>window.__mix[0]);
 assert(mix.duration>0.35&&mix.duration<=4.05,'overlap must respect cap');
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('smart-b'),{},{timeout:5000});
 assert.equal(await page.locator('#audio-player').evaluate(e=>e.playbackRate),1);
 await page.locator('#smart-mix-style').evaluate(e=>{e.value='short';e.dispatchEvent(new Event('change'));});
 assert.equal(await page.evaluate(()=>localStorage.getItem('woodstock-smart-mix-style')),'short');
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('Chromium Smart Mix: analyzed both WAVs, automatic overlap, unchanged playback rate and preference saved');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

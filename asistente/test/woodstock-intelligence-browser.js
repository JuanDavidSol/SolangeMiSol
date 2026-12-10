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
 const target=path.resolve(root,'.'+(['/woodstock-private.html','/woodstock-player-shell.html'].includes(name)?'/woodstock.html':name));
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
 let calls=0,plans=0,reviews=0;
 await page.route('**/*',route=>{
  const url=route.request().url();
  if(url.startsWith(origin))return route.continue();
  if(url.startsWith('https://generativelanguage.googleapis.com/')&&route.request().method()==='POST'){
    const body=route.request().postDataJSON(),prompt=body.contents.at(-1).parts[0].text;
    const offered=body.tools?.[0]?.functionDeclarations||[];
    calls++;
    if(!offered.length){
      const system=body.systemInstruction.parts[0].text;let value;
      if(system.startsWith('Eres el planificador')){plans++;const bad=prompt.includes('Activa normalización; me gustaría');const compound=prompt.includes('Quiero un fundido de seis segundos,');value={steps:compound?[{clause:0,name:'player_number',args:{action:'crossfade',value:6}},{clause:0,name:'player_studio_switch',args:{feature:'normalize',enabled:true}},{clause:0,name:'player_studio_switch',args:{feature:'smartmix',enabled:true}}]:bad?[{clause:0,name:'player_studio_switch',args:{feature:'normalize',enabled:true}},{clause:1,name:'player_number',args:{action:'volume-set',value:6}}]:[{clause:0,name:'player_number',args:{action:'crossfade',value:5}}]};}
      else if(system.startsWith('Revisa de manera independiente')){reviews++;value={approved:true};}
      else throw Error('Unexpected JSON model request');
      return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({candidates:[{content:{role:'model',parts:[{text:JSON.stringify(value)}]},finishReason:'STOP'}]})});
    }
    assert(offered.some(d=>d.name==='player_studio_query'));
    let parts=[{functionCall:{name:'player_studio_query',args:{scope:'studio'}}}];
    if(prompt==='¿Está en favoritas Intelligence-h?')parts=[{functionCall:{name:'player_favorite_track',args:{title:'Intelligence-h',enabled:true}}}];
    if(prompt.includes('cinco resultados ordenados por título'))parts=[{functionCall:{name:'player_query_tracks',args:{source:'all',sort:'title',operation:'list',limit:5,position:1}}}];
    if(prompt.includes('resultados del seis al diez'))parts=[{functionCall:{name:'player_query_tracks',args:{source:'all',sort:'title',operation:'list',limit:5,position:6}}}];
    if(prompt.includes('cantidad total de temas disponibles'))parts=[{functionCall:{name:'player_query_tracks',args:{source:'all',sort:'title',operation:'count'}}}];
    if(prompt.includes(';'))parts=[{functionCall:{name:'player_studio_switch',args:{feature:'normalize',enabled:true}}},{functionCall:{name:'player_studio_switch',args:{feature:'gapless',enabled:true}}}];
    if(prompt.includes('me gustaría un fundido'))parts=[{functionCall:{name:'player_studio_switch',args:{feature:'normalize',enabled:true}}},{functionCall:{name:'player_number',args:{action:'volume-set',value:6}}}];
    if(prompt.includes('qué es'))parts=[{functionCall:{name:'player_studio_switch',args:{feature:'smartmix',enabled:true}}}];
    return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({candidates:[{content:{role:'model',parts},finishReason:'STOP'}]})});
  }
  if(url.startsWith('https://generativelanguage.googleapis.com/')&&route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type,x-goog-api-key','access-control-allow-methods':'POST,OPTIONS'}});
  return route.abort();
 });
 await page.addInitScript(()=>{
  for(const [k,v] of Object.entries({'woodstock-studio-gapless':'false','woodstock-studio-normalize':'false','woodstock-studio-smartmix':'false','woodstock-studio-analysis':'false','woodstock-auto-identify':'false','woodstock-auto-upload':'false','woodstock-aurora-ui':'false','sonora-ai-enabled':'true','sonora-ai-key':'synthetic-test-key','sonora-crossfade':'0'}))localStorage.setItem(k,v);
 });
 await page.goto(origin+'/woodstock.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('0'));
 await page.locator('#chat-speak').uncheck();
 const send=async(text,expected)=>{
  await page.locator('#chat-question').fill(text);await page.locator('#chat-send').click();
  await page.waitForFunction(s=>!document.querySelector('#chat-send').disabled&&document.querySelector('#chat-feed').lastElementChild?.textContent.includes(s),expected,{timeout:20000});
 };
 await send('Activa Smart Mix','Smart Mix activado');
 assert.equal(await page.evaluate(()=>localStorage.getItem('woodstock-studio-smartmix')),'true');
 await send('Desactiva Smart Mix','Smart Mix desactivado');
 await send('Me interesa conocer los ajustes del sonido','Studio:');
 await send('Activa normalización; activa Gapless','Gapless activado');
 assert.equal(await page.evaluate(()=>localStorage.getItem('woodstock-studio-normalize')),'true');
 assert.equal(await page.evaluate(()=>localStorage.getItem('woodstock-studio-gapless')),'true');
 await send('Dime qué es el Smart Mix','¿Quieres que ejecute');
 assert.equal(await page.evaluate(()=>localStorage.getItem('woodstock-studio-smartmix')),'false');
 const originalVolume=await page.locator('#volume').inputValue();
 await send('Activa la normalización; activa Smart Mix; configura el fundido a 6 segundos.','Fundido entre canciones de 6 segundos.');
 assert.equal(await page.evaluate(()=>localStorage.getItem('sonora-crossfade')),'6');
 assert.equal(await page.locator('#volume').inputValue(),originalVolume);
 assert.equal(await page.locator('#set-crossfade').inputValue(),'6');
 await send('Activa normalización; me gustaría un fundido de 6 segundos','No cambié los ajustes: no pude validar');
 assert.equal(await page.locator('#volume').inputValue(),originalVolume);
 await send('Me gustaría un fundido de cinco segundos','Gemini y validación local');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'5');
 assert.equal(await page.locator('#volume').inputValue(),originalVolume);
 await send('Configura el fundido a 6 segundos','Verifiqué 1 ajuste');
 await send('Configura el fundido a 15 segundos','No cambié el fundido');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'6');
 await send('Ajusta el volumen al 60 por ciento','Volumen al 60 por ciento');
 const callsBeforeRelative=calls;
 await send('quiero que la música suene un poquito más suave','Volumen al 50 por ciento');
 assert.equal(Number(await page.locator('#volume').inputValue()),.5);
 await send('Quiero que la música suene un poco más suave.','Volumen al 40 por ciento');
 assert.equal(Number(await page.locator('#volume').inputValue()),.4);
 await send('Quiero que la música suene un poco más fuerte','Volumen al 50 por ciento');
 assert.equal(Number(await page.locator('#volume').inputValue()),.5);
 assert.equal(calls,callsBeforeRelative);
 await send('Baja el volumen en un punto porcentual','Volumen al 49 por ciento');
 assert.equal(Math.round(Number(await page.locator('#volume').inputValue())*100),49);
 await send('Sube el volumen en un punto porcentual','Volumen al 50 por ciento');
 await send('Quiero un fundido de seis segundos, normalización de volumen y Smart Mix activado.','Verifiqué 3 ajustes');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'6');
 assert.equal(Number(await page.locator('#volume').inputValue()),.5);
 await send('Desactiva Smart Mix','Smart Mix desactivado');
 await send('Configura el fundido a 0 segundos','Fundido desactivado');
 await page.locator('#file-picker').setInputFiles([{name:'Intelligence-a.wav',mimeType:'audio/wav',buffer:wav(5,440)},{name:'Intelligence-b.wav',mimeType:'audio/wav',buffer:wav(6,550)}]);
 await page.waitForFunction(()=>[...document.querySelectorAll('.track-duration')].length===2&&document.querySelector('#studio-coverage').textContent.includes('2 archivos locales'));
 await send('Analiza tres pistas pendientes','2 de 2 pistas del lote completadas');
 assert.match(await page.locator('#studio-coverage').textContent(),/2 de 2 archivos/);
 await send('Prepara una sesión DJ de fiesta con dos canciones','Preparé 2 canciones');
 assert.equal(await page.locator('#ai-dj-output li').count(),2);
 assert(calls>=2);assert(plans>=3);assert(reviews>=1);
 // Native and Gapless have different transport implementations. Test both explicitly.
 await send('Desactiva Gapless','Gapless desactivado');
 await page.getByRole('button',{name:'Reproducir Intelligence-a.wav',exact:true}).click();
 await page.waitForFunction(()=>{const a=document.querySelector('#audio-player');return !a.paused&&Number.isFinite(a.duration)&&a.duration>0;});
 await send('Reproduce la canción actual desde la mitad','Posición verificada');
 assert(await page.evaluate(()=>{const a=document.querySelector('#audio-player');return a.currentTime>=a.duration*.45&&a.currentTime<a.duration;}));
 await send('Pausa; activa Smart Mix','Plan de 2 acciones verificado');
 assert(await page.evaluate(()=>document.querySelector('#audio-player').paused));
 assert.equal(await page.evaluate(()=>localStorage.getItem('woodstock-studio-smartmix')),'true');
 await send('Reproduce la canción actual desde la mitad; borra archivos','No ejecuté el plan');
 assert(await page.evaluate(()=>document.querySelector('#audio-player').paused));
 await send('Activa Gapless','Gapless activado');
 await page.getByRole('button',{name:'Reproducir Intelligence-b.wav',exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('#gapless-transport').hidden);
 await send('Reproduce la canción actual desde la mitad','Posición verificada');
 assert(await page.evaluate(()=>{const p=document.querySelector('#gapless-position');return Number(p.value)>=Number(p.max)*.45&&Number(p.value)<Number(p.max);}));
 await send('Pausa; desactiva Smart Mix','Plan de 2 acciones verificado');
 const paused=await page.locator('#gapless-position').inputValue();
 await page.waitForTimeout(350);
 assert.equal(await page.locator('#gapless-position').inputValue(),paused);
 // Context uses the actual last verified setting and does not replay unrelated actions.
 await send('Configura el fundido a 6 segundos','Verifiqué 1 ajuste');
 await send('No, mejor a cuatro segundos','contexto verificado');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'4');
 await send('Mejor al 40 por ciento','La unidad no coincide');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'4');
 await send('Ajusta el volumen al 60 por ciento','Verifiqué 1 ajuste');
 await send('Mejor al 40%','contexto verificado');
 assert.equal(Number(await page.locator('#volume').inputValue()),.4);
 await send('Configura el fundido a 0 segundos','Verifiqué 1 ajuste');
 await send('Reproduce la canción actual desde la mitad','Posición verificada');
 await send('Márcala como favorita','Referencia verificada');
 await send('Agrégala a la cola','Referencia verificada');
 await page.locator('#chat-clear').click();
 await send('Ponla','No tengo una referencia reciente');
 await send('Reproduce la canción actual desde la mitad','Posición verificada');
 await page.locator('#chat-clear').click();
 await send('Haz lo mismo','No tengo una referencia reciente');
 // Multi-turn corrections and manual state changes.
 await send('Configura el fundido a 6 segundos','Verifiqué 1 ajuste');
 await send('Mejor a 4 segundos','contexto verificado');
 await send('Mejor a 2 segundos','contexto verificado');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'2');
 await page.locator('#set-crossfade').evaluate(e=>{e.value='3';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
 await send('Mejor a 1 segundo','Ese ajuste cambió');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'3');
 await send('Configura el fundido a 6 segundos','Verifiqué 1 ajuste');
 await send('Mejor a -4 segundos','No se permiten ajustes negativos');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'6');
 await send('Mejor a 2 segundos','No tengo una referencia reciente');
 await send('Configura el fundido a 6 segundos','Verifiqué 1 ajuste');
 await page.evaluate(()=>{window.__contextRealNow=Date.now;Date.now=()=>window.__contextRealNow()+601000;});
 await send('Mejor a 4 segundos','No tengo una referencia reciente');
 await page.evaluate(()=>{Date.now=window.__contextRealNow;delete window.__contextRealNow;});
 assert.equal(await page.locator('#set-crossfade').inputValue(),'6');
 await send('Configura el fundido a 0 segundos','Verifiqué 1 ajuste');
 await send('Activa Smart Mix; configura el fundido a 4 segundos','Verifiqué 2 ajustes');
 await send('Mejor a 2 segundos','No tengo una referencia reciente');
 assert.equal(await page.locator('#set-crossfade').inputValue(),'4');
 // Read-only previous-track answer must bind a real ID, not generated prose.
 await send('Desactiva Gapless','Gapless desactivado');
 await send('Configura el fundido a 0 segundos','Verifiqué 1 ajuste');
 await page.getByRole('button',{name:'Reproducir Intelligence-a.wav',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('intelligence-a')&&!document.querySelector('#audio-player').paused);
 await page.getByRole('button',{name:'Reproducir Intelligence-b.wav',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('intelligence-b')&&!document.querySelector('#audio-player').paused);
 const refCalls=calls;
 await send('¿Qué canción escuché justo antes de la actual?','La canción que escuchaste justo antes de la actual fue');
 assert((await page.locator('#chat-feed').last().textContent()).includes('Intelligence-a'));
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 await send('puedes colocarla','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 await send('reprodúcela','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 assert.equal(calls,refCalls);
 // Ordinal references must work locally and keep the exact displayed order.
 await page.getByRole('button',{name:'Reproducir Intelligence-b.wav',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('intelligence-b')&&!document.querySelector('#audio-player').paused);
 const ordinalCalls=calls;
 await send('¿Cuáles fueron las dos últimas canciones que escuché?','Canciones recientes distintas');
 const recentReply=await page.locator('#chat-feed').textContent();
 assert(recentReply.includes('1. Intelligence-b')&&recentReply.includes('2. Intelligence-a'));
 await send('te quiero repetir la primera','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 assert(await page.evaluate(()=>document.querySelector('#audio-player').currentTime<1));
 await send('repite la segunda','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 await send('repite la tercera','No tengo esa posición');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 assert.equal(calls,ordinalCalls);
 // Browser-level microphone event simulation: review, correct, discard and direct dispatch.
 await page.evaluate(()=>{
   window.__voiceSession=null;
   window.SpeechRecognition=class{
     start(){window.__voiceSession=this;this.onstart?.();}
     abort(){}
   };
 });
 await page.locator('#set-mic-isolation').evaluate(e=>{e.checked=false;e.dispatchEvent(new Event('change'));});
 await page.locator('#set-mic-review').evaluate(e=>{e.value='smart';e.dispatchEvent(new Event('change'));});
 await page.locator('#chat-mic').click();
 await page.waitForFunction(()=>!!window.__voiceSession);
 const heard=async (alternatives,final=true)=>page.evaluate(({alternatives,final})=>{
   const result=alternatives.map(([transcript,confidence])=>({transcript,confidence}));
   result.isFinal=final;
   window.__voiceSession.onresult({resultIndex:0,results:[result]});
 },{alternatives,final});
 const beforeReview=await page.locator('#volume').inputValue();
 await heard([['baja el volumen',.77],['sube el volumen',.75]],false);
 assert.equal(await page.locator('#volume').inputValue(),beforeReview);
 await heard([['baja el volumen',.77],['sube el volumen',.75]]);
 await page.waitForFunction(()=>!document.querySelector('#voice-review').hidden);
 assert.equal(await page.locator('#volume').inputValue(),beforeReview);
 assert.equal(await page.locator('#chat-question').inputValue(),'baja el volumen');
 await page.locator('#voice-review-options button').nth(1).click();
 assert.equal(await page.locator('#chat-question').inputValue(),'sube el volumen');
 await page.locator('#voice-review-cancel').click();
 assert.equal(await page.locator('#volume').inputValue(),beforeReview);
 await page.waitForFunction(()=>!!window.__voiceSession);
 await heard([['configura el fundido a 2 segundos',.4]]);
 await page.waitForFunction(()=>!document.querySelector('#voice-review').hidden);
 await page.locator('#chat-question').fill('Configura el fundido a 3 segundos');
 await page.locator('#chat-send').click();
 await page.waitForFunction(()=>document.querySelector('#set-crossfade').value==='3');
 await page.waitForFunction(()=>!document.querySelector('#chat-send').disabled);
 await page.locator('#chat-mic').click();
 assert.equal(await page.locator('#voice-review').evaluate(e=>e.hidden),true);
 // Direct voice catalog match must not require Gemini or a confirmation for spacing errors.
 await page.locator('#chat-mic').click();
 await page.waitForFunction(()=>!!window.__voiceSession);
 const directVoiceCalls=calls;
 await heard([['reproduce intelligence a',.94],['reproduce intelligence-a',.93]]);
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('intelligence-a')&&!document.querySelector('#chat-send').disabled);
 assert.equal(await page.locator('#voice-review').evaluate(e=>e.hidden),true);
 assert.equal(calls,directVoiceCalls);
 await page.locator('#chat-mic').click();
 // Reproduce the exact user dialogue without depending on Gemini.
 await page.getByRole('button',{name:'Reproducir Intelligence-b.wav',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#now-title').textContent.toLowerCase().includes('intelligence-b')&&!document.querySelector('#audio-player').paused);
 const historyCalls=calls;
 await send('qué canción fue la que escuchamos anteriormente','La canción que escuchaste justo antes de la actual fue');
 assert((await page.locator('#chat-feed').textContent()).includes('Intelligence-a'));
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 await send('Sí por favor Ponla','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 await send('¿Cuál era la que escuchamos antes?','¿Quieres que la ponga de nuevo?');
 await send('Sí por favor','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 await send('¿Me puedes recordar qué canción escuchamos antes?','¿Quieres que la ponga de nuevo?');
 await send('Sí, por supuesto','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 await send('¿Qué estaba sonando antes?','¿Quieres que la ponga de nuevo?');
 await send('Sí, dale, ponla','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 // 7.3.7: real player mutations and ordinal choice with colloquial follow-ups.
 await send('¿Qué canción estaba reproduciéndose antes?','¿Quieres que la ponga de nuevo?');
 await send('Claro, guárdala','Marcada como favorita:');
 const previousRow=page.locator('.track').filter({hasText:'Intelligence-a'});
 assert.equal(await previousRow.locator('.favorite-button').getAttribute('aria-pressed'),'true');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 await send('Dale, añade esa misma canción a mi cola','Añadida a la cola:');
 assert((await page.locator('#queue-panel').textContent()).includes('Intelligence-a'));
 await send('Retira esa misma canción de mis favoritas','Quitada de favoritas:');
 assert.equal(await previousRow.locator('.favorite-button').getAttribute('aria-pressed'),'false');
 await send('¿Cuáles fueron las dos últimas canciones que escuché?','Canciones recientes distintas');
 const lastList=await page.locator('#chat-feed').evaluate(e=>e.lastElementChild.textContent);
 assert(lastList.includes('1. Intelligence-b')&&lastList.includes('2. Intelligence-a'));
 await send('reproduce la opción dos','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 await send('¿Qué fue lo último que escuchamos?','¿Quieres que la ponga de nuevo?');
 await send('Ya pues, ponla','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-b'));
 // 7.3.8: execute two verified mutations on the same reference.
 await send('¿Qué canción escuchamos antes?','¿Quieres que la ponga de nuevo?');
 await send('Ponla y guárdala','Marcada como favorita:');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 assert.equal(await previousRow.locator('.favorite-button').getAttribute('aria-pressed'),'true');
 assert((await page.locator('#chat-feed').evaluate(e=>e.lastElementChild.textContent)).includes('Reproduciendo'));
 await send('Quítala de mis favoritas y añádela a la cola','Añadida a la cola:');
 assert.equal(await previousRow.locator('.favorite-button').getAttribute('aria-pressed'),'false');
 assert((await page.locator('#queue-panel').textContent()).includes('Intelligence-a'));
 await send('¿Qué canción escuchamos antes?','¿Quieres que la ponga de nuevo?');
 const beforeMixedQueue=await page.locator('#queue-panel').textContent();
 await send('Ponla y borra todo','No cambié nada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 assert.equal(await page.locator('#queue-panel').textContent(),beforeMixedQueue);
 await send('¿Qué canción escuchamos antes?','¿Quieres que la ponga de nuevo?');
 await send('Guárdala y quítala de mis favoritas','No cambié nada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-a'));
 assert.equal(calls,historyCalls);
 // 7.3.9: the reported bug -- a tool result with 14 matches, 5 visible, then choose option 3.
 await page.locator('#file-picker').setInputFiles(Array.from({length:12},(_,i)=>({name:'Intelligence-'+String.fromCharCode(99+i)+'.wav',mimeType:'audio/wav',buffer:wav(6,660+i*20)})));
 await page.waitForFunction(()=>document.querySelector('#library-count').textContent.includes('14 TEMAS')&&document.querySelectorAll('.track-duration').length===14);
 // An older set of local search choices must not mask the new tool list.
 await page.evaluate(()=>localStorage.setItem('sonora-ai-enabled','false'));
 await send('Busca canciones Intelligence','Encontré estas opciones');
 await page.evaluate(()=>localStorage.setItem('sonora-ai-enabled','true'));
 await send('Muéstrame cinco resultados ordenados por título','Hay más resultados disponibles.');
 const displayed=await page.locator('#chat-feed').evaluate(e=>e.lastElementChild.textContent);
 assert(displayed.includes('Encontré 14 canciones.'));
 const displayedRows=await page.locator('#chat-feed .chat-message').last().locator('ol li').evaluateAll(rows=>rows.map(r=>({number:r.value,text:r.textContent})));
 assert.deepEqual(displayedRows.map(r=>r.number),[1,2,3,4,5],JSON.stringify(displayedRows));
 assert.match(displayedRows[2].text,/Intelligence-c/i,JSON.stringify(displayedRows));
 const collectionCalls=calls;
 await send('Reproduce la opción 3','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-c'));
 await send('Pon la quinta','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-e'));
 assert.equal(calls,collectionCalls);
 await send('Reproduce la opción 6','No tengo esa posición');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-e'));
 await send('Muéstrame los resultados del seis al diez','Hay más resultados disponibles.');
 const pageTwo=await page.locator('#chat-feed').evaluate(e=>e.lastElementChild.textContent);
 const pageTwoRows=await page.locator('#chat-feed .chat-message').last().locator('ol li').evaluateAll(rows=>rows.map(r=>({number:r.value,text:r.textContent})));
 assert.deepEqual(pageTwoRows.map(r=>r.number),[6,7,8,9,10],JSON.stringify(pageTwoRows));
 assert.match(pageTwoRows[0].text,/Intelligence-f/i,JSON.stringify(pageTwoRows));
 assert.match(pageTwoRows[2].text,/Intelligence-h/i,JSON.stringify(pageTwoRows));
 const pageTwoCalls=calls;
 await send('Reproduce la opción 8','Referencia verificada');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-h'));
 assert.equal(calls,pageTwoCalls);
 await send('Dime la cantidad total de temas disponibles','Encontré 14 canciones que cumplen');
 await send('Reproduce la opción 8','No tengo una referencia reciente');
 assert((await page.locator('#now-title').textContent()).toLowerCase().includes('intelligence-h'));
 // 7.4.0: verify the actual session diagnostics, reference transition and clearing.
 await page.locator('#woodstock-diagnostics summary').click();
 const diag=page.locator('#woodstock-diagnostics-output');
 assert.match(await diag.textContent(),/ordinal/);
 assert.match(await diag.textContent(),/rejected/);
 assert.match(await diag.textContent(),/action-verified/);
 assert(!/Intelligence-|synthetic-test-key|Reproduce la opción/.test(await diag.textContent()));
 // Expired confirmation must not mutate even if Gemini had proposed a real track.
 const auditRow=page.locator('.track').filter({hasText:'Intelligence-h'});
 await send('¿Está en favoritas Intelligence-h?','¿Confirmas que quieres');
 const beforeConfirm=await auditRow.locator('.favorite-button').getAttribute('aria-pressed');
 await page.evaluate(()=>{window.__auditNow=Date.now;Date.now=()=>window.__auditNow()+121000;});
 try{await send('Sí','La confirmación anterior caducó');}
 finally{await page.evaluate(()=>{Date.now=window.__auditNow;delete window.__auditNow;});}
 assert.equal(await auditRow.locator('.favorite-button').getAttribute('aria-pressed'),beforeConfirm);
 await send('¿Está en favoritas Intelligence-h?','¿Confirmas que quieres');
 await send('Sí','favorita');
 assert.equal(await auditRow.locator('.favorite-button').getAttribute('aria-pressed'),'true');
 const beforeDiagCalls=calls;
 for(let i=0;i<10;i++){
  await send('¿Qué canción está sonando?','La canción actual es');
  await send('Guárdala','Marcada como favorita');
  await send('Quítala de mis favoritas','Quitada de favoritas');
 }
 assert.equal(calls,beforeDiagCalls);
 assert.equal((await diag.textContent()).split('\n\n').length,12);
 await page.locator('#chat-clear').click();
 assert.equal(await diag.textContent(),'Todavía no hay peticiones.');
 await send('Reproduce la opción 3','No tengo una referencia reciente');
 assert.match(await diag.textContent(),/#1 · text · ordinal/);
 assert.match(await diag.textContent(),/rejected/);
 assert.equal(calls,beforeDiagCalls);
 // Account UI preview: two fixed profiles, password and recovery screens, isolated draft photos.
 await page.goto(origin+'/woodstock-account-preview.html',{waitUntil:'domcontentloaded'});
 assert.equal(await page.locator('#select .profile').count(),2);
 assert.equal(await page.getByText('Agregar perfil',{exact:true}).count(),0);
 for(const slot of [0,1]){
   await page.locator('[data-slot="'+slot+'"]').click();
   assert.equal(await page.locator('#login').isVisible(),true);
   assert.equal(await page.locator('#login input[type=password]').isDisabled(),true);
   assert.equal(await page.locator('#login-name').textContent(),'Perfil '+(slot+1));
   await page.locator('#forgot').click();
   assert.equal(await page.locator('#recovery').isVisible(),true);
   await page.locator('#email-recovery').click();
   assert.equal(await page.locator('#reset').isVisible(),true);
   assert.equal(await page.locator('#reset input[type=password]:disabled').count(),2);
   assert.equal(await page.locator('#code-field').isVisible(),false);
   assert.equal(await page.locator('#reset-code').isDisabled(),true);
   await page.locator('#back').click();await page.locator('#back').click();await page.locator('#back').click();
   assert.equal(await page.locator('#select').isVisible(),true);
 }
 await page.locator('#tab-profile').click();
 await page.locator('[data-edit-slot="0"]').click();
 await page.locator('#display-name').fill('Mi perfil');
 await page.locator('#save').click();
 assert.equal(await page.locator('#name-0').textContent(),'Mi perfil');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
 await page.locator('#photo').setInputFiles({name:'profile.png',mimeType:'image/png',buffer:png});
 await page.waitForFunction(()=>document.querySelector('#avatar-0 img')?.src.startsWith('data:image/jpeg'));
 await page.locator('[data-edit-slot="1"]').click();
 assert.equal(await page.locator('#avatar-edit img').count(),0);
 await page.locator('#display-name').fill('Otro perfil');await page.locator('#save').click();
 assert.equal(await page.locator('#name-1').textContent(),'Otro perfil');
 await page.locator('[data-edit-slot="0"]').click();assert.equal(await page.locator('#avatar-edit img').count(),1);
 await page.locator('#remove').click();assert.equal(await page.locator('#avatar-0 img').count(),0);
 await page.locator('#photo').setInputFiles({name:'bad.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
 await page.waitForFunction(()=>document.querySelector('#photo-error').textContent.includes('JPG'));
 await page.locator('#back').click();
 for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:900});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow at '+width);
   await page.locator('[data-slot="1"]').click();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'login overflow at '+width);
   await page.locator('#back').click();
 }
 // Simulate authenticated account UI independently of real credentials and SMTP.
 let activeAccount=0,pendingEmail=false,oldConfirmed=false,activeEmail='david@example.invalid',resetRequested=false;
 const testAvatar=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=4;return c.toDataURL('image/jpeg');});
 let failPrivateMemory=false,failedMemoryWrites=0,savedGeminiForTest=false,proxyCalls=0,proxyFailure=null,proxyAttempts=[];
 const playbackBySlot={1:{revision:null,values:{}},2:{revision:null,values:{}}},playbackWrites=[];
 const fallbackModels=['gemini-test','gemini-9-flash-lite','gemini-8-flash','gemini-7-flash','gemini-6-flash','gemini-5-flash','gemini-4-flash','gemini-3-flash'];
 const personal={1:{revision:null,favorites:[],playlists:[]},2:{revision:null,favorites:[],playlists:[]}};let revision=0;const histories={1:{revision:null,enabled:true,events:[]},2:{revision:null,enabled:true,events:[]}};const tastes={1:{revision:null,terms:[]},2:{revision:null,terms:[]}};const notes={1:{revision:null,enabled:false,notes:[]},2:{revision:null,enabled:false,notes:[]}};
 await page.route('**/api/woodstock-account/**',async route=>{
   const req=route.request(),action=new URL(req.url()).pathname.split('/').at(-1),b=req.method()==='POST'?req.postDataJSON():{};
   const profile=()=>({slot:activeAccount,displayName:activeAccount===1?'David':'Solange',avatar:testAvatar});
   const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   if(action==='status')return reply({enabled:true,profiles:[{slot:1,displayName:'David',avatar:testAvatar},{slot:2,displayName:'Solange',avatar:testAvatar}]});
   if(action==='login'){if(b.password!=='ExamplePassword123')return reply({error:'Contraseña incorrecta.'},401);activeAccount=b.slot;return reply({profile:profile()});}
   if(new URL(req.url()).pathname.includes('/library/stream/')){
     assert.equal(new URL(req.url()).searchParams.get('slot'),String(activeAccount));
     return route.fulfill({status:200,contentType:'audio/wav',body:wav(2,440)});
   }
   if(action==='playback'){
     const slot=Number(req.headers()['x-woodstock-slot']);if(slot!==activeAccount)return reply({error:'Wrong profile'},409);
     const state=playbackBySlot[slot];
     if(req.method()==='POST'){if(b.revision!==state.revision)return reply({error:'Conflict'},409);playbackWrites.push(b.patch);state.values={...state.values,...b.patch};state.revision='rev-'+(++revision);}
     return reply({playback:state});
   }
   if(action==='gemini-credential')return reply({remembered:savedGeminiForTest&&activeAccount===1,...(savedGeminiForTest?{shared:true}:{})});
   if(new URL(req.url()).pathname.includes('/gemini/')){
     assert.equal(activeAccount,1);assert.equal(req.headers()['x-woodstock-slot'],'1');assert.equal(req.headers()['x-goog-api-key'],undefined);proxyCalls++;
     if(action==='models')return reply({models:fallbackModels.map(name=>({name:'models/'+name,supportedGenerationMethods:['generateContent']}))});
     assert.equal(action,'generate');assert(fallbackModels.includes(b.model));assert.ok(b.request.contents.length);proxyAttempts.push(b.model);
     if(proxyFailure&&b.model===proxyFailure.model)return reply({error:'Synthetic model failure',...(proxyFailure.local?{code:'WOODSTOCK_RATE_LIMIT'}:{})},proxyFailure.status);
     return reply({candidates:[{content:{parts:[{text:'conexión correcta'}]}}]});
   }
   if(action==='tracks'){assert.equal(req.headers()['x-woodstock-slot'],String(activeAccount));return reply([{id:'a'.repeat(64),name:'Shared A.mp3',size:100,mime:'audio/mpeg'},{id:'b'.repeat(64),name:'Shared B.mp3',size:100,mime:'audio/mpeg'}]);}
   if(failPrivateMemory&&['history','preferences','conversation'].includes(action)){if(req.method()==='POST')failedMemoryWrites++;return reply({error:'Temporary memory outage'},503);}
   if(action==='conversation'){
     assert.equal(req.headers()['x-woodstock-slot'],String(activeAccount));const c=notes[activeAccount];
     if(req.method()==='POST'){assert.equal(b.revision,c.revision);const op=b.operation;if(op.type==='enable')c.enabled=op.value;if(op.type==='note')c.notes.unshift({id:'note-1',text:op.text,at:Date.now()});if(op.type==='clear')c.notes=[];if(op.type==='remove')c.notes=c.notes.filter(n=>n.id!==op.id);c.revision='rev-'+(++revision);}
     return reply({conversation:c});
   }
   if(action==='preferences'){
     assert.equal(req.headers()['x-woodstock-slot'],String(activeAccount));const p=tastes[activeAccount];
     if(req.method()==='POST'){assert.equal(b.revision,p.revision);const op=b.operation;if(op.type==='replace'){const i=p.terms.indexOf(op.term);assert(i>=0);p.terms[i]=op.next;}else{p.terms=p.terms.filter(t=>t!==op.term);if(op.type==='add')p.terms.push(op.term);if(op.type==='clear')p.terms=[];}p.revision='rev-'+(++revision);}
     return reply({preferences:p});
   }
   if(action==='history'){
     assert.equal(req.headers()['x-woodstock-slot'],String(activeAccount));const h=histories[activeAccount];
     if(req.method()==='POST'){assert.equal(b.revision,h.revision);const op=b.operation;if(op.type==='enable')h.enabled=op.value;if(op.type==='clear')h.events=[];if(op.type==='play'&&h.enabled)h.events.unshift({id:op.id,trackId:op.trackId,name:op.name,at:Date.now()});h.revision='rev-'+(++revision);}
     return reply({history:h});
   }
   if(action==='collection'){
     assert.equal(req.headers()['x-woodstock-slot'],String(activeAccount));
     const c=personal[activeAccount];
     if(req.method()==='POST'){
       assert.equal(b.revision,c.revision);const op=b.operation;
       if(op.type==='favorite'){c.favorites=c.favorites.filter(id=>id!==op.trackId);if(op.value)c.favorites.push(op.trackId);}
       if(op.type==='create')c.playlists.push({id:'personal-'+activeAccount,name:op.name,ids:[]});
       if(op.type==='add')c.playlists.find(p=>p.id===op.listId).ids.push(op.trackId);
       if(op.type==='replace-playlists')c.playlists=structuredClone(op.playlists);
       c.revision='rev-'+(++revision);
     }
     return reply({collection:c});
   }
   if(action==='me')return activeAccount?reply({profile:profile(),email:activeAccount===1?activeEmail:'solange@example.invalid'}):reply({error:'Inicia sesión.'},401);
   if(action==='email-change'){assert.equal(activeAccount,1);assert.equal(b.currentPassword,'ExamplePassword123');assert.equal(b.email,'new@example.invalid');pendingEmail=true;return reply({ok:true});}
   if(action==='email-verify'){assert(pendingEmail);if(b.code!=='123456')return reply({error:'Código incorrecto.'},401);if(b.which==='old'){oldConfirmed=true;return reply({complete:false});}assert(oldConfirmed);activeEmail='new@example.invalid';activeAccount=0;return reply({complete:true});}
   if(action==='password-change'){assert.equal(activeAccount,2);assert.equal(b.currentPassword,'ExamplePassword123');assert.equal(b.password,'NewExamplePassword123');activeAccount=0;return reply({ok:true,sessionsRevoked:true});}
   if(action==='recover'){assert.equal(b.slot,2);resetRequested=true;return reply({ok:true});}
   if(action==='reset'){assert(resetRequested);assert.equal(b.slot,2);assert.equal(b.code,'123456');assert.equal(b.password,'ResetExamplePassword123');return reply({ok:true,sessionsRevoked:true});}
   return reply({error:'Unexpected test action'},400);
 });
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#mode-label').textContent.includes('ACCESO PRIVADO'));
 assert.equal(await page.locator('#name-0').textContent(),'David');
 assert.equal(await page.locator('#name-1').textContent(),'Solange');
 assert.equal(await page.locator('#avatar-0 img').count(),1);
 assert.equal(await page.locator('#avatar-1 img').count(),1);
 await page.locator('[data-slot="0"]').click();
 await page.locator('#login-password').fill('incorrect');await page.locator('#login-submit').click();
 await page.waitForFunction(()=>document.querySelector('#login-error').textContent.includes('incorrecta'));
 await page.locator('#login-password').fill('ExamplePassword123');await page.locator('#login-submit').click();
 await page.waitForURL('**/woodstock-private.html?slot=*');
 failPrivateMemory=true;savedGeminiForTest=true;
 await page.goto(origin+'/woodstock-private.html?slot=1',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('2'));
 await page.waitForFunction(()=>!document.documentElement.classList.contains('woodstock-booting'));
 assert.equal(await page.locator('#memory-enabled').isDisabled(),true);
 assert.match(await page.locator('#memory-stats').textContent(),/no disponible temporalmente/);
 assert.equal(failedMemoryWrites,0);
 // Recover the previously unavailable data in the same document, not through a reload.
 tastes[1].terms=['Recovery test preference'];
 histories[1].events=[{id:'test-recovered-event',trackId:'a'.repeat(64),name:'Shared A.mp3',at:Date.now(),outcome:'finished'}];
 notes[1].notes=[{id:'test-recovered-note',text:'Recovery test note',at:Date.now()}];
 failPrivateMemory=false;
 await page.evaluate(()=>{window.__memoryRecoveryMarker='same-document';window.dispatchEvent(new Event('online'));});
 await page.waitForFunction(()=>!document.querySelector('#memory-enabled').disabled&&document.querySelector('#memory-preferences').textContent.includes('Recovery test preference'));
 assert.match(await page.locator('#memory-stats').textContent(),/1 reproducciones iniciadas/);
 await send('Muestra mis recuerdos conversacionales','Recovery test note');
 assert.equal(await page.evaluate(()=>window.__memoryRecoveryMarker),'same-document');
 // A failed write is not blindly retried; the saved state is read again before later edits.
 failPrivateMemory=true;
 await page.locator('#memory-enabled').evaluate(el=>{el.checked=false;el.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.waitForFunction(()=>document.querySelector('#memory-stats').textContent.includes('no disponible temporalmente'));
 assert.equal(failedMemoryWrites,1);
 failPrivateMemory=false;
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.waitForFunction(()=>!document.querySelector('#memory-enabled').disabled&&document.querySelector('#memory-enabled').checked);
 assert.equal(failedMemoryWrites,1);
 assert.equal(histories[1].enabled,true);
 assert.equal(await page.evaluate(()=>window.__memoryRecoveryMarker),'same-document');
 // Restore fixture contents for the remaining independent tests.
 tastes[1].terms=[];histories[1].events=[];notes[1].notes=[];
 const connectPanel=page.locator('details.cloud-library').filter({has:page.getByText('↻ Woodstock Connect · Mi reproducción',{exact:true})});
 await connectPanel.locator('summary').click();
 playbackBySlot[1]={revision:'remote-sound',values:{'sonora-rate':'1.25','sonora-crossfade':'4','sonora-eq':'[1,2,3,4,5]','woodstock-studio-space':'true','sonora-volume':'0.25',queue:['b'.repeat(64)],resume:{id:'a'.repeat(64),position:12}}};
 const beforeSyncWrites=playbackWrites.length;
 await connectPanel.getByRole('button',{name:'Sincronizar ahora',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#playback-rate').value==='1.25'&&document.querySelector('#set-crossfade').value==='4'&&document.querySelector('#studio-space').checked);
 assert.equal(await page.locator('#volume').inputValue(),'0.8');
 assert.equal(await page.locator('#audio-player').evaluate(el=>el.paused),true);
 assert.equal(playbackWrites.length,beforeSyncWrites);
 assert.match(await connectPanel.textContent(),/Continuar:/);
 // Two devices edit the same crossfade field and an independent rate field.
 await page.locator('#open-settings').click();
 await page.evaluate(()=>{const fade=document.querySelector('#set-crossfade'),rate=document.querySelector('#playback-rate');fade.value='6';fade.dispatchEvent(new Event('input',{bubbles:true}));rate.value='1.5';rate.dispatchEvent(new Event('change',{bubbles:true}));});
 playbackBySlot[1]={revision:'remote-conflict',values:{...playbackBySlot[1].values,'sonora-crossfade':'8',queue:['a'.repeat(64)]}};
 await page.locator('#close-settings').click();
 await connectPanel.getByRole('button',{name:'Sincronizar ahora',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#set-crossfade').value==='8'&&document.querySelector('#playback-rate').value==='1.5');
 assert.equal(playbackBySlot[1].values['sonora-crossfade'],'8');
 assert.equal(playbackBySlot[1].values['sonora-rate'],'1.5');
 assert.deepEqual(playbackBySlot[1].values.queue,['a'.repeat(64)]);
 assert.deepEqual(playbackWrites.slice(beforeSyncWrites),[{'sonora-rate':'1.5'}]);
 assert.equal(await page.locator('#audio-player').evaluate(el=>el.paused),true);
 await page.locator('#open-settings').click();
 assert.equal(await page.locator('#set-key').inputValue(),'');
 assert.equal(await page.locator('#set-remember-key').isChecked(),true);
 const directBefore=calls;
 await page.locator('#list-models').click();
 await page.waitForFunction(()=>Array.from(document.querySelector('#gemini-model-select').options).some(o=>o.value==='gemini-test'));
 await page.locator('#gemini-model-select').selectOption('gemini-test');
 await page.locator('#test-ai').click();
 await page.waitForFunction(()=>document.querySelector('#ai-test-status').textContent.includes('conectado correctamente'));
 assert.equal(proxyCalls,2);assert.equal(calls,directBefore);
 assert.equal(await page.locator('#set-key').isDisabled(),true);
 assert.equal(await page.locator('#set-remember-key').isDisabled(),true);
 for(const [model,status] of [['gemini-8-flash',503],['gemini-7-flash',429],['gemini-6-flash',404],['gemini-5-flash',504]]){
   proxyFailure={model,status};proxyAttempts=[];
   await page.locator('#gemini-model-select').selectOption(model);
   await page.locator('#test-ai').click();
   await page.waitForFunction(()=>document.querySelector('#ai-test-status').textContent.includes('conectado correctamente'));
   assert.equal(proxyAttempts[0],model);assert.equal(proxyAttempts.length,2);assert.notEqual(proxyAttempts[1],model);
   assert.match(await page.locator('#ai-active-model').textContent(),/Modelo de respaldo utilizado/);
   if(status===429){proxyAttempts=[];await page.locator('#test-ai').click();await page.waitForFunction(()=>document.querySelector('#ai-test-status').textContent.includes('conectado correctamente'));assert.equal(proxyAttempts.length,1);assert.notEqual(proxyAttempts[0],model);}
 }
 for(const [model,status,local] of [['gemini-4-flash',429,true],['gemini-3-flash',403,false]]){
   proxyFailure={model,status,local};proxyAttempts=[];
   await page.locator('#gemini-model-select').selectOption(model);
   await page.locator('#test-ai').click();
   await page.waitForFunction(()=>document.querySelector('#ai-test-status').textContent.includes('Synthetic model failure'));
   assert.deepEqual(proxyAttempts,[model]);
 }
 proxyFailure=null;assert.equal(calls,directBefore);
 await page.locator('#close-settings').click();
 failPrivateMemory=false;savedGeminiForTest=false;
 await page.goto(origin+'/woodstock-account-preview.html',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#mode-label').textContent.includes('ACCESO PRIVADO'));
 await page.locator('[data-slot="0"]').click();
 await page.waitForURL(url=>url.pathname==='/woodstock-private.html'&&url.searchParams.get('slot')==='1');
 await page.locator('#private-profile-menu > summary').click();
 await page.getByRole('button',{name:'Volver a mi cuenta',exact:true}).click();
 await page.waitForURL('**/woodstock-account-preview.html?view=profile');
 await page.locator('#open-conversation').click();
 await page.waitForFunction(()=>document.querySelector('#conversation-status').textContent.includes('disponible'));
 assert.equal(await page.locator('#conversation-add').isDisabled(),true);
 await page.locator('#conversation-enabled').check();
 await page.locator('#conversation-note').fill('Example private note');
 await page.locator('#conversation-add').click();
 await page.waitForFunction(()=>document.querySelector('#conversation-items').textContent.includes('Example private note'));
 let privateAiCalls=0;
 await page.route('https://generativelanguage.googleapis.com/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type,x-goog-api-key'}});
   privateAiCalls++;const body=route.request().postDataJSON();
   assert.equal(body.tools,undefined);
   assert.deepEqual(JSON.parse(body.contents[0].parts[0].text),{pregunta:'Retomar tema',recuerdos_seleccionados:['Example private note']});
   return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({candidates:[{content:{parts:[{text:'Respuesta de prueba privada'}]}}]})});
 });
 await page.locator('#memory-assistant summary').click();
 assert.equal(await page.locator('#memory-ai-notes input:checked').count(),0);
 await page.locator('#memory-ai-key').fill('test-only-key');
 await page.locator('#memory-ai-question').fill('Retomar tema');
 await page.locator('#memory-ai-send').click();
 assert.equal(privateAiCalls,0);
 await page.locator('#memory-ai-notes input').check();
 await page.locator('#memory-ai-send').click();
 await page.waitForFunction(()=>document.querySelector('#memory-ai-answer').textContent.includes('Respuesta de prueba privada'));
 assert.equal(privateAiCalls,1);
 assert.equal(await page.locator('#memory-ai-key').inputValue(),'');
 assert.equal(await page.locator('#memory-ai-notes input:checked').count(),0);
 await page.locator('#back').click();
 assert.equal(await page.locator('#memory-ai-answer').textContent(),'');
 await page.locator('#open-library').click();
 await page.waitForFunction(()=>document.querySelector('#private-library-status').textContent.includes('2 canciones'));
 await page.waitForFunction(()=>document.querySelector('#private-collection-status').textContent.includes('disponibles')&&document.querySelectorAll('#private-library-items > div').length===2);
 assert.equal(await page.locator('#private-library-items > div').count(),2);
 await page.waitForFunction(()=>document.querySelector('#private-history-status').textContent.includes('disponible'));
 await page.waitForFunction(()=>document.querySelector('#private-taste-status').textContent.includes('disponibles'));
 await page.locator('#private-taste-panel summary').click();
 await page.locator('#private-taste-input').fill('Shared B');
 await page.locator('#private-taste-add').click();
 await page.waitForFunction(()=>document.querySelector('#private-taste-status').textContent.includes('actualizado'));
 assert.match(await page.locator('#private-recommendations').textContent(),/Shared B.mp3.*Coincide con tus gustos/);
 assert.deepEqual(tastes[2].terms,[]);
 await page.locator('#private-history-panel summary').click();
 assert.equal(await page.locator('#private-history-enabled').isChecked(),true);
 await page.locator('#private-history-enabled').uncheck();
 await page.waitForFunction(()=>document.querySelector('#private-history-status').textContent.includes('guardada'));
 assert.equal(histories[1].enabled,false);assert.equal(histories[2].enabled,true);
 await page.getByRole('button',{name:'Añadir a favoritas: Shared A.mp3'}).click();
 await page.waitForFunction(()=>document.querySelector('#private-collection-status').textContent.includes('Guardado'));
 await page.locator('#private-library-filter').selectOption('favorites');
 assert.equal(await page.locator('#private-library-items > div').count(),1);
 await page.locator('#private-list-name').fill('Lista David');await page.locator('#private-list-create').click();
 await page.waitForFunction(()=>Array.from(document.querySelector('#private-library-filter').options).some(o=>o.text==='Lista David'));
 await page.locator('#private-library-filter').selectOption('all');
 await page.getByRole('combobox',{name:'Añadir a lista: Shared B.mp3'}).selectOption('personal-1');
 await page.waitForFunction(()=>document.querySelector('#private-collection-status').textContent.includes('Guardado'));
 await page.locator('#private-library-filter').selectOption('personal-1');
 assert.equal(await page.locator('#private-library-items > div').count(),1);
 assert.match(await page.locator('#private-library-items').textContent(),/Shared B/);
 await page.locator('#private-library-filter').selectOption('all');
 await page.locator('#private-library-search').fill('Shared B');
 assert.equal(await page.locator('#private-library-items > div').count(),1);
 await page.locator('#back').click();
 await page.locator('#open-security').click();
 await page.waitForFunction(()=>document.querySelector('#current-email').textContent.includes('david@example.invalid'));
 await page.locator('#security-current').fill('ExamplePassword123');await page.locator('#security-email').fill('new@example.invalid');await page.locator('#change-email').click();
 await page.locator('#old-email-code').fill('000000');await page.locator('#confirm-old-email').click();
 await page.waitForFunction(()=>document.querySelector('#security-status').textContent.includes('incorrecto'));
 await page.locator('#old-email-code').fill('123456');await page.locator('#confirm-old-email').click();
 await page.waitForFunction(()=>document.querySelector('#security-status').textContent.includes('Código aceptado'));
 await page.locator('#new-email-code').fill('123456');await page.locator('#confirm-new-email').click();
 await page.waitForFunction(()=>document.querySelector('#login-error').textContent.includes('Correo actualizado'));
 await page.locator('#back').click();
 assert.equal(await page.locator('#name-0').textContent(),'David');
 assert.equal(await page.locator('#name-1').textContent(),'Solange');
 assert.equal(await page.locator('#avatar-0 img').count(),1);
 assert.equal(await page.locator('#avatar-1 img').count(),1);
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#avatar-0 img')?.src.startsWith('data:image/jpeg'));
 await page.locator('[data-slot="1"]').click();
 await page.locator('#login-password').fill('ExamplePassword123');await page.locator('#login-submit').click();
 await page.waitForURL('**/woodstock-private.html?slot=*');
 await page.locator('#private-profile-menu > summary').click();
 await page.getByRole('button',{name:'Volver a mi cuenta',exact:true}).click();
 await page.waitForURL('**/woodstock-account-preview.html?view=profile');
 await page.locator('#open-conversation').click();
 await page.waitForFunction(()=>document.querySelector('#conversation-status').textContent.includes('disponible'));
 assert.equal(await page.locator('#conversation-enabled').isChecked(),false);
 assert.doesNotMatch(await page.locator('#conversation-items').textContent(),/Example private note/);
 assert.equal(await page.locator('#memory-ai-notes input').count(),0);
 assert.equal(await page.locator('#memory-ai-send').isDisabled(),true);
 assert.equal(await page.locator('#memory-ai-answer').textContent(),'');
 await page.locator('#back').click();
 await page.locator('#open-library').click();
 await page.waitForFunction(()=>document.querySelector('#private-library-status').textContent.includes('2 canciones'));
 await page.waitForFunction(()=>document.querySelector('#private-collection-status').textContent.includes('disponibles')&&document.querySelectorAll('#private-library-items > div').length===2);
 assert.equal(await page.locator('#private-library-items > div').count(),2);
 assert.equal(await page.locator('#private-audio').getAttribute('src'),null);
 assert.equal(await page.locator('#private-library-filter option').count(),2);
 assert.equal(await page.locator('#private-library-items button[aria-pressed=true]').count(),0);
 await page.locator('#private-library-filter').selectOption('favorites');
 assert.equal(await page.locator('#private-library-items > div').count(),0);
 await page.waitForFunction(()=>document.querySelector('#private-history-status').textContent.includes('disponible'));
 assert.equal(await page.locator('#private-history-enabled').isChecked(),true);
 assert.equal(histories[1].enabled,false);
 await page.waitForFunction(()=>document.querySelector('#private-taste-status').textContent.includes('disponibles'));
 assert.equal(await page.locator('#private-taste-items button').count(),0);
 assert.doesNotMatch(await page.locator('#private-recommendations').textContent(),/Shared B.mp3/);
 assert.deepEqual(tastes[1].terms,['Shared B']);
 assert.deepEqual(personal[1].favorites,['a'.repeat(64)]);
 assert.deepEqual(personal[1].playlists[0].ids,['b'.repeat(64)]);
 await page.locator('#back').click();
 await page.locator('#open-security').click();
 await page.waitForFunction(()=>document.querySelector('#current-email').textContent.includes('solange@example.invalid'));
 await page.locator('#security-current').fill('ExamplePassword123');await page.locator('#security-password').fill('NewExamplePassword123');await page.locator('#security-repeat').fill('NewExamplePassword123');await page.locator('#change-password').click();
 await page.waitForFunction(()=>document.querySelector('#login-error').textContent.includes('Contraseña actualizada'));
 await page.locator('#forgot').click();await page.locator('#email-recovery').click();
 await page.locator('#reset-code').fill('123456');await page.locator('#new-password').fill('ResetExamplePassword123');await page.locator('#confirm-password').fill('ResetExamplePassword123');await page.locator('#reset-submit').click();
 await page.waitForFunction(()=>document.querySelector('#login-error').textContent.includes('Contraseña actualizada'));
 assert.equal(await page.locator('#reset-code').inputValue(),'');
 assert.equal(await page.locator('#new-password').inputValue(),'');
 // Load the complete player at a separate route, never the legacy cache or token.
 await page.route('**/api/sonora/**',route=>{throw Error('Unexpected legacy API in private player: '+route.request().url());});
 activeAccount=1;
 await page.goto(origin+'/woodstock-private.html?slot=1',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('2'));
 assert.match(await page.locator('#private-profile-menu > summary').textContent(),/David/);
 await page.locator('#private-profile-menu > summary').click();
 const profileButton=page.getByRole('button',{name:'Volver a mi cuenta',exact:true});
 assert.equal(await profileButton.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
 assert.equal(await profileButton.locator('svg').count(),1);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#private-profile-menu').evaluate(el=>el.open),false);
 assert.equal(await page.locator('#set-key').inputValue(),'');
 assert.match(await page.locator('#playlist-select').textContent(),/Lista David/);
 assert.equal(await page.locator('#track-list .favorite-button[aria-pressed=true]').count(),1);
 assert.equal(await page.evaluate(()=>localStorage.getItem('sonora-ai-key')),'synthetic-test-key');
 activeAccount=2;
 await page.goto(origin+'/woodstock-private.html?slot=2',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('2'));
 assert.match(await page.locator('#private-profile-menu').textContent(),/Solange/);
 await send('Muestra mis recuerdos conversacionales','No tienes recuerdos guardados');
 await send('Recuerda en mi memoria conversacional: Una nota de prueba','Activa tu memoria conversacional');
 assert.equal(notes[2].notes.length,0);
 await send('Activa mi memoria conversacional','Memoria conversacional activada');
 await send('Recuerda en mi memoria conversacional: Una nota de prueba','Recuerdo guardado en tu cuenta privada');
 assert.equal(notes[2].notes[0].text,'Una nota de prueba');
 assert.equal(notes[1].notes[0].text,'Example private note');
 assert.doesNotMatch(await page.locator('#playlist-select').textContent(),/Lista David/);
 assert.equal(await page.locator('#track-list .favorite-button[aria-pressed=true]').count(),0);
 await page.getByRole('button',{name:'Marcar Shared B.mp3 como favorita',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#track-list .favorite-button[aria-pressed=true]'));
 for(let i=0;i<50&&!personal[2].favorites.includes('b'.repeat(64));i++)await new Promise(r=>setTimeout(r,100));
 assert.deepEqual(personal[2].favorites,['b'.repeat(64)]);
 assert.deepEqual(personal[1].favorites,['a'.repeat(64)]);
 page.once('dialog',dialog=>dialog.accept('Lista privada Solange'));
 await page.locator('#new-playlist').click();
 await page.waitForFunction(()=>document.querySelector('#playlist-select').textContent.includes('Lista privada Solange'));
 assert.equal(personal[2].playlists[0].name,'Lista privada Solange');
 assert.equal(personal[1].playlists[0].name,'Lista David');
 page.once('dialog',dialog=>dialog.accept('Lista renombrada Solange'));
 await page.locator('#rename-playlist').click();
 await page.waitForFunction(()=>document.querySelector('#playlist-select').textContent.includes('Lista renombrada Solange'));
 assert.equal(personal[2].playlists[0].name,'Lista renombrada Solange');
 await page.locator('#chat-speak').uncheck();
 await send('Recuerda que me gusta el jazz','Lo recordaré como gusto musical');
 assert.deepEqual(tastes[2].terms,['me gusta el jazz']);
 assert.deepEqual(tastes[1].terms,['Shared B']);
 await send('Cambia mi preferencia 1 a Me gusta el rock','Cambié el gusto de tu cuenta');
 assert.deepEqual(tastes[2].terms,['Me gusta el rock']);
 await page.locator('#playlist-select').selectOption('');
 await page.getByRole('button',{name:'Reproducir Shared B.mp3',exact:true}).click();
 for(let i=0;i<50&&!histories[2].events.length;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal(histories[2].events[0]?.trackId,'b'.repeat(64));
 assert.equal(histories[1].events.length,0);
 await page.locator('#private-profile-menu > summary').click();
 await page.getByRole('button',{name:'Volver a mi cuenta',exact:true}).click();
 await page.waitForURL('**/woodstock-account-preview.html?view=profile');
 await page.goto(origin+'/woodstock-private.html?slot=2',{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('2'));
 assert.equal(await page.locator('#track-list .favorite-button[aria-pressed=true]').count(),1);
 assert.match(await page.locator('#playlist-select').textContent(),/Lista renombrada Solange/);
 assert.doesNotMatch(await page.locator('#playlist-select').textContent(),/Lista David/);
 assert.match(await page.locator('#memory-preferences').textContent(),/Me gusta el rock/);
 await send('Retoma mi recuerdo 1','Una nota de prueba');
 await send('Olvida mi recuerdo 1','Recuerdo eliminado de tu cuenta');
 assert.equal(notes[2].notes.length,0);
 assert.equal(notes[1].notes[0].text,'Example private note');
 await send('Olvida mi preferencia 1','Quité de tu cuenta el gusto');
 assert.deepEqual(tastes[2].terms,[]);
 assert.deepEqual(tastes[1].terms,['Shared B']);
 await page.goto(origin+'/woodstock-private.html?slot=1',{waitUntil:'domcontentloaded'});
 await page.waitForURL('**/woodstock-account-preview.html?view=profile');
 assert.equal(errors.length,0,errors.join('\n'));
 // A fresh device context can save shared audio, then reopen a private URL with no network.
 // Real private player auto-download, no manual click, followed by no duplicate download.
 const autoContext=await browser.newContext();
 try{
   const autoPage=await autoContext.newPage(),audioBytes=wav(2,660),hash=require('node:crypto').createHash('sha256').update(audioBytes).digest('hex');let downloads=0;
   await autoPage.route('**/api/woodstock-account/**',async route=>{
     const path=new URL(route.request().url()).pathname,action=path.split('/').at(-1);
     if(path.includes('/library/stream/')){downloads++;return route.fulfill({status:200,contentType:'audio/wav',body:audioBytes});}
     if(action==='metadata')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({lyrics:'[00:00.00] Prueba de sonido original',duration:2,privateNote:'not shared'})});
     const data={status:{enabled:true,profiles:[{slot:1,displayName:'David',avatar:null},{slot:2,displayName:'Solange',avatar:null}]},me:{profile:{slot:1,displayName:'David',avatar:null}},tracks:[{id:hash,name:'Auto offline.wav',size:audioBytes.length,mime:'audio/wav'}],collection:{collection:{revision:null,favorites:[],playlists:[]}},history:{history:{revision:null,enabled:true,events:[]}},preferences:{preferences:{revision:null,terms:[]}},conversation:{conversation:{revision:null,enabled:false,notes:[]}}}[action];
     return route.fulfill({status:data?200:404,contentType:'application/json',body:JSON.stringify(data||{})});
   });
   await autoPage.goto(origin+'/woodstock-private.html?slot=1',{waitUntil:'domcontentloaded'});
   await autoPage.waitForFunction(()=>typeof WoodstockOffline!=='undefined');
   assert.equal(await autoPage.evaluate(async()=>{const old=await caches.open('woodstock-private-offline-shell-v3');await old.put('/woodstock.html',new Response('old shell'));return await WoodstockOffline.prepareShell();}),true);
   assert.equal(await autoPage.evaluate(async()=>Boolean(await (await caches.open('woodstock-private-offline-shell-v3')).match('/woodstock.html'))),true);
   await autoPage.waitForFunction(()=>document.querySelector('#private-offline-panel')?.textContent.includes('1 de 1 canciones descargadas'),{},{timeout:30000});
   assert.equal(downloads,1);
   await autoPage.waitForFunction(async()=> (await WoodstockOffline.metadata()).some(r=>r.data.lyrics?.includes('Prueba de sonido original')));
   assert.equal(await autoPage.evaluate(async()=> (await WoodstockOffline.metadata())[0].data.privateNote),undefined);
   await autoPage.reload({waitUntil:'domcontentloaded'});
   await autoPage.waitForFunction(()=>document.querySelector('#private-offline-panel')?.textContent.includes('1 de 1 canciones descargadas'));
   assert.equal(await autoPage.evaluate(async()=> (await WoodstockOffline.list()).length),1);
   assert.equal(downloads,1);
   await autoPage.waitForFunction(()=>!document.documentElement.classList.contains('woodstock-booting'));
   for(const width of [320,390,430]){
     await autoPage.setViewportSize({width,height:844});
     await autoPage.locator('.mobile-dock').waitFor({state:'visible'});
     assert.equal(await autoPage.locator('.mobile-dock').isVisible(),true);
     await autoPage.locator('[data-mobile-target=library]').click();
     assert.equal(await autoPage.locator('[data-mobile-target=library]').getAttribute('aria-current'),'true');
     assert(await autoPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'mobile horizontal overflow '+width);
     await autoPage.locator('[data-mobile-target=assistant]').click();
     assert.equal(await autoPage.locator('[data-mobile-target=assistant]').getAttribute('aria-current'),'true');
     await autoPage.locator('[data-mobile-target=settings]').click();
     assert.equal(await autoPage.locator('#settings').isVisible(),true);
     await autoPage.locator('#close-settings').click();
     await autoPage.locator('[data-mobile-target=player]').click();
   }
   await autoPage.setViewportSize({width:1280,height:800});
   assert.equal(await autoPage.locator('.mobile-dock').isVisible(),false);
 }finally{await autoContext.close();}
 const offlineContext=await browser.newContext();
 try{
   const offlinePage=await offlineContext.newPage();const offlineErrors=[];offlinePage.on('pageerror',e=>offlineErrors.push(e.message));
   await offlinePage.goto(origin+'/woodstock-offline.html',{waitUntil:'domcontentloaded'});
   await offlinePage.waitForFunction(()=>typeof WoodstockOffline!=='undefined');
   const audioBytes=Array.from(wav(2,440));
   await offlinePage.evaluate(async bytes=>{
     const blob=new Blob([new Uint8Array(bytes)],{type:'audio/wav'});
     const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
     let rejected=false;try{await WoodstockOffline.save('a'.repeat(64),'Bad',blob);}catch{rejected=true;}if(!rejected)throw Error('Invalid hash accepted');
     await WoodstockOffline.save(id,'Offline verified.wav',blob);
     await WoodstockOffline.saveMetadata(id,{lyrics:'[00:00.00] Prueba de sonido original',duration:2,privateNote:'not shared'});
     const rows=await WoodstockOffline.list();if(rows.length!==1||Object.keys(rows[0]).sort().join(',')!=='blob,id,name')throw Error('Unexpected offline data');
     const c=document.createElement('canvas');c.width=c.height=4;const avatar=c.toDataURL('image/jpeg');
     WoodstockOffline.rememberProfiles([{slot:1,displayName:'David',avatar,email:'private@example.invalid',token:'never-cache'},{slot:2,displayName:'Solange',avatar}]);
     if(WoodstockOffline.profiles().some(p=>Object.keys(p).sort().join(',')!=='avatar,displayName,slot'))throw Error('Private data in selector');
     WoodstockOffline.rememberSound(1,{'sonora-volume':'0.31','sonora-crossfade':'4','sonora-ai-key':'never-cache','sonora-playlists':'private','sonora-eq':'invalid','woodstock-music-memory-v1':'private'});
     WoodstockOffline.rememberSound(2,{'sonora-volume':'0.67','sonora-crossfade':'7'});
     const a=WoodstockOffline.soundSettings(1),b=WoodstockOffline.soundSettings(2);
     if(Object.keys(a).sort().join(',')!=='sonora-crossfade,sonora-volume'||a['sonora-volume']!=='0.31'||b['sonora-volume']!=='0.67')throw Error('Unsafe or mixed offline settings');
     const playlist={id:'11111111-1111-4111-8111-111111111111',name:'David offline list',ids:[id]};
     if(!WoodstockOffline.rememberCollection(1,{favorites:[id],playlists:[playlist],token:'never-cache',history:['never-cache']}))throw Error('Collection not saved');
     if(!WoodstockOffline.rememberCollection(2,{favorites:[],playlists:[{...playlist,name:'Solange offline list'}]}))throw Error('Collection not saved');
     if(Object.keys(WoodstockOffline.collection(1)).sort().join(',')!=='favorites,playlists')throw Error('Unexpected private fields');
     if(WoodstockOffline.rememberCollection(1,{favorites:['invalid'],playlists:[]}))throw Error('Invalid collection accepted');
     if(WoodstockOffline.collection(1).favorites[0]!==id)throw Error('Invalid update erased snapshot');
     for(const scope of ['/woodstock-private.html','/woodstock-account-preview.html','/woodstock.html']){
       const reg=await navigator.serviceWorker.register('/woodstock-private-sw.js',{scope});
       if(!reg.active)await new Promise((resolve,reject)=>{const w=reg.installing||reg.waiting;if(!w)return reject(Error('Missing worker'));w.addEventListener('statechange',()=>{if(w.state==='activated')resolve();else if(w.state==='redundant')reject(Error('Worker failed'));});if(w.state==='activated')resolve();});
     }
   },audioBytes);
   await offlineContext.setOffline(true);
   await offlinePage.goto(origin+'/woodstock.html',{waitUntil:'domcontentloaded'});
   await offlinePage.waitForFunction(()=>document.querySelector('#offline-profiles')?.children.length===2);
   assert.equal(await offlinePage.locator('#offline-profiles img').count(),2);
   assert.equal(await offlinePage.locator('input[type=password]').count(),0);
   await offlinePage.getByRole('button',{name:'David',exact:true}).click();
   await offlinePage.waitForURL('**/woodstock-private.html?slot=1&offline=1');
   await offlinePage.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('1'));
   assert.match(await offlinePage.locator('#private-profile-menu > summary').textContent(),/David/);
   await offlinePage.waitForFunction(()=>document.querySelector('#volume').value==='0.31');
   assert.match(await offlinePage.locator('#playlist-select').textContent(),/David offline list/);
   assert.doesNotMatch(await offlinePage.locator('#playlist-select').textContent(),/Solange offline list/);
   assert.equal(await offlinePage.locator('.favorite-button[aria-pressed=true]').count(),1);
   assert.equal(await offlinePage.locator('#private-profile-menu').getByRole('button',{name:'Correo y contraseña'}).count(),0);
   await offlinePage.getByRole('button',{name:'Reproducir Offline verified.wav',exact:true}).click();
   await offlinePage.waitForFunction(()=>document.querySelector('#audio-player').currentTime>0);
   await offlinePage.waitForFunction(()=>document.body.textContent.includes('Prueba de sonido original'));
   await offlinePage.locator('#private-profile-menu > summary').click();
   await offlinePage.getByRole('button',{name:'Cambiar de perfil',exact:true}).click();
   await offlinePage.getByRole('button',{name:'Solange',exact:true}).click();
   await offlinePage.waitForURL('**/woodstock-private.html?slot=2&offline=1');
   await offlinePage.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('1'));
   assert.match(await offlinePage.locator('#private-profile-menu > summary').textContent(),/Solange/);
   await offlinePage.waitForFunction(()=>document.querySelector('#volume').value==='0.67');
   assert.match(await offlinePage.locator('#playlist-select').textContent(),/Solange offline list/);
   assert.doesNotMatch(await offlinePage.locator('#playlist-select').textContent(),/David offline list/);
   assert.equal(await offlinePage.locator('.favorite-button[aria-pressed=true]').count(),0);
   await offlinePage.locator('#volume').evaluate(el=>{el.value='0.42';el.dispatchEvent(new Event('input',{bubbles:true}));});
   await offlinePage.waitForFunction(()=>WoodstockOffline.soundSettings(2)['sonora-volume']==='0.42');
   await offlinePage.reload({waitUntil:'domcontentloaded'});
   await offlinePage.waitForFunction(()=>document.querySelector('#library-count')?.textContent.includes('1'));
   await offlinePage.waitForFunction(()=>document.querySelector('#volume').value==='0.42');
   assert.match(await offlinePage.locator('#playlist-select').textContent(),/Solange offline list/);
   assert.equal(await offlinePage.evaluate(()=>WoodstockOffline.soundSettings(1)['sonora-volume']),'0.31');
   assert.equal(offlineErrors.length,0,offlineErrors.join('\n'));
 }finally{await offlineContext.close();}
 console.log('Chromium Intelligence: local commands, mocked Gemini tool routing, mutation safeguards, analysis batch and DJ session passed');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

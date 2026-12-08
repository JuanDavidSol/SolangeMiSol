'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const {normalizeControlIntent:norm,voiceNumbers:num,cognitiveValidatePlan:validate,cognitiveLocalPlan:local,cognitiveRelevant:relevant,cognitiveExpected:expect,cognitiveVerify:verify}=new Function(slice('function djIntent(','function smartMixPlan(')+slice('function intelligenceIntent(','const readOnlyPlayerActions=')+slice('function cleanVoiceCommand(','function semanticMusicIntent(')+';return {normalizeControlIntent,voiceNumbers,cognitiveValidatePlan,cognitiveLocalPlan,cognitiveRelevant,cognitiveExpected,cognitiveVerify};')();
let count=0;const failures=[],groups={};
function check(group,name,fn){count++;groups[group]=(groups[group]||0)+1;try{fn();}catch(e){failures.push(name+': '+e.message);}}
const valid=(message,commands)=>validate(message,commands.map((command,clause)=>({clause,command})),norm,num).ok;
const p=message=>local(message,norm,num,()=>null,()=>null);
const sw=(feature,enabled)=>({type:'intelligence-switch',feature,enabled});
const v=value=>({type:'volume-step',value}),vol=value=>({type:'volume-set',value}),fade=value=>({type:'crossfade',value});
for(const a of ['Quiero que','Quisiera que','Me gustaría que','Necesito que'])for(const b of ['la música','el sonido','el audio'])for(const [terms,dir] of [[['un poco más suave','un poquito más suave','más suave','más bajito','más bajo','menos fuerte'],-1],[['un poco más fuerte','un poquito más fuerte','más fuerte','más alto'],1]])for(const c of terms){
 const req=a+' '+b+' suene '+c;
 check('qualitative',req,()=>{assert(relevant(req,norm));assert.deepEqual(p(req),[{clause:0,command:v(dir*.1)}]);});
 check('qualitative','wrong direction '+req,()=>assert(!valid(req,[v(-dir*.1)])));
 check('qualitative','absolute confusion '+req,()=>assert(!valid(req,[vol(.01)])));
 check('qualitative','large change '+req,()=>assert(!valid(req,[v(dir*.25)])));
}
for(const [feature,alias] of Object.entries({normalize:'normalización de volumen',adaptive:'ecualización adaptativa',space:'audio envolvente',protect:'protección de picos',overlap:'crossfade real',preload:'precarga',analysis:'análisis automático',gapless:'Gapless',smartmix:'Smart Mix'}))for(const [verb,enabled] of [['Activa',true],['Enciende',true],['Desactiva',false],['Apaga',false]]){
 const req=verb+' '+alias;
 check('switch',req,()=>assert.deepEqual(p(req),[{clause:0,command:sw(feature,enabled)}]));
 check('switch','opposite '+req,()=>assert(!valid(req,[sw(feature,!enabled)])));
 check('switch','extra '+req,()=>assert(!valid(req,[vol(.06)])));
}
for(const n of [0,1,2,4,6,8,12,13,30])for(const verb of ['Configura','Ajusta','Pon','Fija']){
 const req=verb+' el fundido a '+n+' segundos';
 check('fade',req,()=>assert.equal(valid(req,[fade(n)]),n<=12));
 check('fade','units '+req,()=>assert(!valid(req,[vol(n/100)])));
}
for(const n of [1,5,10,20,25,26,50,100,150])for(const [verb,dir] of [['Baja',-1],['Sube',1]]){
 const rel=verb+' el volumen en '+n+' puntos porcentuales',abs=verb+' el volumen al '+n+' por ciento';
 check('volume',rel,()=>assert.equal(valid(rel,[v(dir*n/100)]),n<=25));
 check('volume','absolute instead of relative '+rel,()=>assert(!valid(rel,[vol(n/100)])));
 check('volume',abs,()=>assert(valid(abs,[vol(n/100)])));
 check('volume','relative instead of absolute '+abs,()=>assert(!valid(abs,[v(dir*n/100)])));
}
for(const a of ['Activa normalización','Desactiva normalización','Activa Smart Mix','Desactiva Smart Mix']){
 const first=sw(a.includes('normalización')?'normalize':'smartmix',a.startsWith('Activa'));
 for(const n of [0,1,6,12]){
  const req=a+'; configura el fundido a '+n+' segundos';
  check('compound',req,()=>assert(valid(req,[first,fade(n)])));
  check('compound','omitted '+req,()=>assert(!validate(req,[{clause:0,command:first}],norm,num).ok));
  check('compound','wrong unit '+req,()=>assert(!valid(req,[first,vol(n/100)])));
  check('compound','out of order '+req,()=>assert(!validate(req,[{clause:1,command:fade(n)},{clause:0,command:first}],norm,num).ok));
 }
}
for(const req of ['No quiero que la música suene más suave','No actives Smart Mix','¿Qué pasaría si activo Smart Mix?','Dime cómo se configura el fundido','Quiero saber cómo bajar el volumen','No cambies el volumen','Configura el fundido sin tocar el volumen']){
 check('nonmutation',req,()=>{assert(!relevant(req,norm));assert(!valid(req,[v(-.1)]));assert(!valid(req,[sw('smartmix',true)]));});
}
for(const [style,word] of [['short','cortas'],['balanced','equilibradas'],['long','largas']])for(const candidate of ['short','balanced','long']){
 const req='Prefiero las transiciones '+word;
 check('style',req+' => '+candidate,()=>assert.equal(valid(req,[{type:'intelligence-mix-style',style:candidate}]),candidate===style));
}
for(const current of [0,.01,.05,.1,.3,.6,.95,1,1.2,1.5])for(const limit of [1,1.25,1.5])for(const dir of [-1,1]){
 const before={volume:current,crossfade:6,rate:1,'studio:normalize':true},expected=expect(v(dir*.1),before,limit);
 check('state','state '+current+' '+limit+' '+dir,()=>{assert.equal(expected.value,Math.max(0,Math.min(limit,current+dir*.1)));assert(verify(before,{...before,volume:expected.value},expected));assert(!verify(before,{...before,volume:expected.value,crossfade:4},expected));});
}
console.log(JSON.stringify({cases:count,passed:count-failures.length,failed:failures.length,groups,failures:failures.slice(0,30)},null,2));
assert.equal(failures.length,0,failures.slice(0,30).join('\n'));

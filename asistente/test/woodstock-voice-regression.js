'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const {decide,exact,hints}=new Function(slice('function voiceExactTrackIntent(','function classifyVoiceTranscript(')+';return {decide:voiceTranscriptDecision,exact:voiceExactTrackIntent,hints:applyVoicePhraseHints};')();
const norm=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w\s]/g,' ').trim();
const classify=s=>({pausa:'pause','pausa la musica':'pause',reanuda:'play',siguiente:'next',anterior:'previous','sube el volumen':'up','baja el volumen':'down','no subas el volumen':'negative'})[norm(s)]||null;
const a=(transcript,confidence)=>({transcript,confidence});
let n=0;const check=fn=>{fn();n++;};
for(const score of [undefined,0,.1,.4,.619,.62,.7,.8,.95,1,NaN,-1,2]){
 check(()=>assert.equal(decide([a('pausa',score)],norm,classify).action,score>0&&score<.62?'review':'send'));
 check(()=>assert.equal(decide([a('pausa',score)],norm,classify,'always').action,'review'));
}
for(const [one,two] of [['pausa','reanuda'],['siguiente','anterior'],['sube el volumen','baja el volumen'],['sube el volumen','no subas el volumen']]){
 for(const score of [.65,.8,.95,undefined,0]){
  check(()=>assert.equal(decide([a(one,score),a(two,score)],norm,classify).action,'review'));
  check(()=>assert.equal(decide([a(one,score),a(two,score)],norm,classify).text,one));
 }
}
check(()=>assert.equal(decide([a('pausa',.95),a('reanuda',.2)],norm,classify).action,'send'));
check(()=>assert.equal(decide([a('pausa',.8),a('pausa la música',.79)],norm,classify).action,'send'));
check(()=>assert.equal(decide([a('pon Mockingbird',.7),a('pon mocking bird',.69)],norm,classify).action,'review'));
check(()=>assert.equal(decide([a('pon Mockingbird',.95),a('pon mocking bird',.3)],norm,classify).action,'send'));
check(()=>assert.equal(decide([a('pausa',.95),a('Pausa',.94)],norm,classify).candidates.length,1));
check(()=>assert.equal(decide([a(' ',.7)],norm,classify).action,'ignore'));
check(()=>assert.equal(decide([],norm,classify).action,'ignore'));
check(()=>assert.equal(decide(Array.from({length:8},(_,i)=>a('palabra '+i,.7)),norm,classify).candidates.length,5));
check(()=>assert.equal(decide([a('no subas el volumen',.8),a('sube el volumen',.81)],norm,classify).action,'review'));
check(()=>assert.equal(decide([a('hola',.7)],norm,()=>{throw Error('unavailable')}).action,'send'));
const library=[{id:'m',title:'Mockingbird',artist:'Eminem'},{id:'l',title:'Say Yes to Heaven',artist:'Lana Del Rey'},{id:'x',displayName:'Intelligence-a.wav'}];
const normal=s=>norm(s).replace(/\s+/g,' ').trim().replace(/ (wav|mp3|flac)$/,'');
const cmd=s=>normal(s).replace(/^(?:puedes|podrias|quiero|por favor) /,'');
for(const prefix of ['pon','reproduce','puedes reproducir','coloca','quiero escuchar'])for(const [title,id] of [['Mockingbird','m'],['mocking bird','m'],['Mocking bird de Eminem','m'],['say yes to heaven','l'],['say yes to heaven de Lana Del Rey','l']]){
 check(()=>assert.equal(exact(prefix+' '+title,library,normal,cmd)?.id,id));
}
for(const phrase of ['no pongas Mockingbird','pon mockingbird y luego pausa','pon mockingbird; pausa','pon Mockingbird de Otro','pon mockinbird','pon la primera','pon la música','¿Cómo reproduzco mockingbird?','pon mockingbird y baja el volumen'])check(()=>assert.equal(exact(phrase,library,normal,cmd),null));
check(()=>assert.equal(exact('pon mockingbird',[...library,{id:'dupe',title:'Mockingbird',artist:'Another'}],normal,cmd),null));
check(()=>assert.equal(exact('pon mockingbird de Eminem',[...library,{id:'dupe',title:'Mockingbird',artist:'Another'}],normal,cmd)?.id,'m'));
check(()=>assert.equal(decide([a('pausa',.5),a('pausa la música',.7)],norm,classify).action,'send'));
check(()=>assert.equal(decide([a('pausa',.5),a('pausa la música',.7),a('reanuda',.6)],norm,classify).action,'review'));
check(()=>assert.equal(decide([a('pausa',.5),a('pausa la música',.7)],norm,classify,'always').action,'review'));
class Phrase{constructor(phrase,boost){this.phrase=phrase;this.boost=boost;}}
const session={phrases:[]};check(()=>assert.equal(hints(session,Phrase),true));
check(()=>assert.equal(session.phrases.length,12));
check(()=>assert(session.phrases.every(p=>p.boost<=2)));
check(()=>assert.equal(hints({},Phrase),false));
check(()=>assert.equal(hints({phrases:[]},undefined),false));
check(()=>assert.equal(hints({phrases:[]},class{constructor(){throw Error('unsupported')}}),false));

check(()=>assert.equal(decide([a('pon Mockingbird',0),a('pon otra canción',0)],norm,classify).action,'review'));
check(()=>assert.equal(decide([a('pon Mockingbird',undefined),a('pon otra canción',undefined)],norm,classify).action,'review'));
check(()=>assert.equal(decide([a('hola',0)],norm,classify).action,'send'));
const accounts=fs.readFileSync(path.join(__dirname,'../server/woodstock-accounts.js'),'utf8');
const cleanPlayback=new Function(accounts.slice(accounts.indexOf('function cleanPlayback('),accounts.indexOf('function validGeminiKey('))+';return cleanPlayback;')();
const playbackKeys=new Function(html.match(/const privatePlaybackKeys=new Set\(\[[^\n]+\]\);/)[0]+';return privatePlaybackKeys;')();
for(const key of ['woodstock-mic-language','woodstock-mic-review','woodstock-mic-duck','woodstock-mic-isolation'])check(()=>assert.equal(playbackKeys.has(key),true));
for(const locale of ['es-PE','es-MX','es-ES','es-US','en-US'])check(()=>assert.equal(cleanPlayback({'woodstock-mic-language':locale})['woodstock-mic-language'],locale));
for(const mode of ['smart','always'])check(()=>assert.equal(cleanPlayback({'woodstock-mic-review':mode})['woodstock-mic-review'],mode));
for(const invalid of ['true','false','invalid',true,null])check(()=>assert.equal(cleanPlayback({'woodstock-mic-review':invalid}),null));
for(const invalid of ['xx-XX','es',true,null])check(()=>assert.equal(cleanPlayback({'woodstock-mic-language':invalid}),null));
check(()=>assert.deepEqual(cleanPlayback({'woodstock-mic-language':'es-PE','woodstock-mic-review':'always','woodstock-mic-duck':'true','woodstock-mic-isolation':'false'}),{'woodstock-mic-language':'es-PE','woodstock-mic-review':'always','woodstock-mic-duck':'true','woodstock-mic-isolation':'false'}));

console.log('Voice transcription: '+n+' checks passed; confidence, alternatives, contradictory commands and review mode');

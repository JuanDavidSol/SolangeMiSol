'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const decide=new Function(slice('function voiceTranscriptDecision(','function classifyVoiceTranscript(')+';return voiceTranscriptDecision;')();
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
console.log('Voice transcription: '+n+' checks passed; confidence, alternatives, contradictory commands and review mode');

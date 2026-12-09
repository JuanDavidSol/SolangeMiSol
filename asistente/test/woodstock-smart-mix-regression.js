'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const extract=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const measure=new Function(extract('function studioMeasure(','const studioPendingKey=')+';return studioMeasure;')();
const {smartMixPlan,smartMixVoice}=new Function(extract('function djFeatures(','      let djSession=')+';return {smartMixPlan,smartMixVoice};')();
const sr=48000,n=sr*12,p=new Float32Array(n);
for(let i=sr;i<n-sr*2;i++)p[i]=.15*Math.sin(2*Math.PI*440*i/sr);
const m=measure([p],sr);assert.equal(m.version,2);assert(m.edges.audible);assert(m.edges.introQuiet>=.9&&m.edges.introQuiet<=1.1);assert(m.edges.outroQuiet>=1.8&&m.edges.outroQuiet<=2.1);
assert.equal(measure([new Float32Array(n)],sr).edges.audible,false);
const t=(id,key='Do mayor',other={})=>({id,duration:180,studioAnalysis:{key,bpm:120,bpmConfidence:80,energy:70,lufs:-16,edges:{introQuiet:.5,outroQuiet:.5,audible:true}},...other});
const a=t('a'),b=t('b','Sol mayor');
assert.equal(smartMixPlan(a,b,8,'short').seconds,2);
assert.equal(smartMixPlan(a,b,8,'balanced').seconds,5);
assert.equal(smartMixPlan(a,b,8,'long').seconds,7);
assert.equal(smartMixPlan(a,b,3,'long').seconds,3);
assert.equal(smartMixPlan(a,t('c','Fa♯ menor'),8).seconds,0);
assert.equal(smartMixPlan(a,{id:'b',duration:180},8).seconds,0);
assert.equal(smartMixPlan(a,{...b,remoteOnly:true},8).seconds,0);
assert.equal(smartMixPlan(a,b,0).seconds,0);
assert.equal(smartMixPlan({...a,album:'x',artist:'y'},{...b,album:'x',artist:'y'},8).seconds,0);
const norm=x=>x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
assert.deepEqual(smartMixVoice('Activa Smart Mix',norm),{enabled:true});
assert.deepEqual(smartMixVoice('Prefiero las transiciones cortas',norm),{style:'short'});
assert.equal(smartMixVoice('No actives Smart Mix',norm),null);
for(const script of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(script[1].trim())new Function(script[1]);

const accounts=fs.readFileSync(path.join(__dirname,'../server/woodstock-accounts.js'),'utf8');
const cleanPlayback=new Function(accounts.slice(accounts.indexOf('function cleanPlayback('),accounts.indexOf('function validGeminiKey('))+';return cleanPlayback;')();
const playbackKeys=new Function(html.match(/const privatePlaybackKeys=new Set\(\[[^\n]+\]\);/)[0]+';return privatePlaybackKeys;')();
const key='woodstock-smart-mix-style';
assert(playbackKeys.has(key));
for(const style of ['short','balanced','long'])assert.deepEqual(cleanPlayback({[key]:style,'woodstock-studio-smartmix':'true'}),{[key]:style,'woodstock-studio-smartmix':'true'});
for(const invalid of ['','auto','true',true,null,0,{}])assert.equal(cleanPlayback({[key]:invalid}),null);
const keyInit=html.match(/smartMixStyle\.value=\['short','balanced','long'\][^\n]+/)[0];
for(const [saved,expected] of [['short','short'],['balanced','balanced'],['long','long'],[null,'balanced'],['bad','balanced']]){
 const control={};new Function('smartMixStyle','readSetting',keyInit)(control,()=>saved);assert.equal(control.value,expected);
}
const command=html.slice(html.indexOf('function smartMixCommand('),html.indexOf('      let skipSilence'));
for(const style of ['short','balanced','long']){
 const control={},writes=[];new Function('smartMixStyle','saveSetting',command+';return smartMixCommand;')(control,(k,v)=>writes.push([k,v]))({style});
 assert.equal(control.value,style);assert.deepEqual(writes,[[key,style]]);
}
console.log('Smart Mix private preference: allowed styles, invalid values, restored UI and voice setting passed');

console.log('Smart Mix edge analysis, duration caps, harmonic rejection, local fallback, preference and syntax passed');

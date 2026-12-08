'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const extract=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const measure=new Function(extract('function studioMeasure(','async function analyzeStudioTrack(')+';return studioMeasure;')();
const gain=new Function('studioFlags',extract('function studioGain(','function stopStudioTail(')+';return studioGain;')({normalize:true});
const sr=48000,n=sr*8,tone=new Float32Array(n),quiet=new Float32Array(n),pulse=new Float32Array(n),silent=new Float32Array(n);
for(let i=0;i<n;i++){tone[i]=.1*Math.sin(2*Math.PI*1000*i/sr);quiet[i]=tone[i]*.5;pulse[i]=.35*Math.exp(-30*((i/sr)%0.5))*Math.sin(2*Math.PI*120*i/sr);}
const a=measure([tone],sr),b=measure([quiet],sr),c=measure([pulse],sr),d=measure([silent],sr);
assert(Math.abs(a.lufs-b.lufs-6.0206)<.02);
assert(Math.abs(a.peakDb+20)<.02);
assert.equal(c.bpm,120);
assert.equal(d.lufs,null);
assert(gain({studioAnalysis:{lufs:-25,peakDb:-.5}})<1);
assert(gain({studioAnalysis:{lufs:-9,peakDb:-.1}})<1);
assert(gain({studioAnalysis:{lufs:-25,peakDb:-9}})<=Math.pow(10,6/20));
console.log('Studio synthetic regression checks passed');

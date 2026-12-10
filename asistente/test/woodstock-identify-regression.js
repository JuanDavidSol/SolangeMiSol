'use strict';
const assert=require('node:assert/strict');
const {hints,selectRecording,compact,identify,catalogCandidates,enrichKnown,validArtwork,creditTitle,structuredCredits,directWorkCredits}=require('../server/woodstock-identify');
const id='12345678-1234-1234-1234-123456789012',release='22345678-1234-1234-1234-123456789012',work='32345678-1234-1234-1234-123456789012';
const recording={id,title:'Example Song',length:200000,'artist-credit':[{name:'Example Artist'}],releases:[{id:release,title:'Example Album',date:'2020-01-01',status:'Official'}],tags:[{name:'pop',count:3}]};
const q=hints({name:'Example Artist - Example Song.mp3',duration:'200'});
assert.deepEqual(q,{title:'Example Song',artist:'Example Artist',album:'',duration:200});
assert.equal(selectRecording([recording],q),recording);
assert.equal(selectRecording([recording],{...q,duration:250}),null);
assert.equal(selectRecording([recording],{...q,artist:'Wrong'}),null);
assert.equal(selectRecording([recording,{...recording,id:release}],q),null);
assert.equal(selectRecording([recording],{...q,artist:'',duration:0}),null);
assert.equal(compact(recording,q).album,'Example Album');
assert.equal(compact({...recording,releases:[...recording.releases,{id:work,title:'Different album'}]},q).album,'');
let calls=0;
global.fetch=async url=>{
  calls++;
  if(url.startsWith('https://musicbrainz.org/ws/2/recording/?'))return Response.json({recordings:[recording]});
  if(url.startsWith('https://musicbrainz.org/ws/2/recording/'+id))return Response.json({relations:[{type:'performance',work:{id:work}}]});
  if(url.startsWith('https://musicbrainz.org/ws/2/work/'+work))return Response.json({relations:[{type:'composer',artist:{name:'Example Writer'}}]});
  if(url.startsWith('https://lrclib.net/api/get?'))return Response.json({id:12,trackName:'Example Song',artistName:'Example Artist',duration:200,syncedLyrics:'[00:00.00] Test line'});
  throw Error('Unexpected external URL');
};
(async()=>{
 const result=await identify({name:'Example Artist - Example Song.mp3',duration:200});
 assert.equal(result.status,'matched');
 assert.deepEqual(result.metadata.composers,['Example Writer']);
 assert.equal(result.metadata.lyricsId,12);
 assert.equal(result.metadata.lyricsAvailable,true);
 assert.equal(result.metadata.lyrics,undefined);
 assert.equal(result.metadata.coverReference,'https://coverartarchive.org/release/'+release+'/front-250');
 await identify({name:'Example Artist - Example Song.mp3',duration:200});
 assert.equal(calls,4);
 assert.equal(validArtwork('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'),'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg');
 assert.equal(validArtwork('https://is1-ssl.mzstatic.com.evil.example/cover.jpg'),'');
 global.fetch=async url=>{
  if(url.startsWith('https://musicbrainz.org/ws/2/recording/?'))return Response.json({recordings:[recording,{...recording,id:'42345678-1234-1234-1234-123456789012'}]});
  if(url.startsWith('https://musicbrainz.org/ws/2/recording/'))return Response.json({...recording,id:url.split('/').pop().split('?')[0],relations:[{type:'performance',work:{id:work}}]});
  if(url.startsWith('https://musicbrainz.org/ws/2/work/'))return Response.json({relations:[{type:'composer',artist:{name:'Example Writer'}}]});
  if(url.startsWith('https://itunes.apple.com/search?'))return Response.json({results:[{kind:'song',trackId:42,trackName:'Example Song',artistName:'Example Artist',collectionName:'Example Album',trackTimeMillis:200000,releaseDate:'2020-01-01',artworkUrl100:'https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg'}]});
  if(url.startsWith('https://lrclib.net/api/get?'))return Response.json({id:12,trackName:'Example Song',artistName:'Example Artist',duration:200,syncedLyrics:'[00:00.00] Test line'});
  throw Error('Unexpected URL');
 };
 const enriched=await enrichKnown({title:'Example Song',artist:'Example Artist',duration:200});
 assert.equal(enriched.status,'enriched');
 assert.deepEqual(enriched.metadata.composers,['Example Writer']);
 assert.equal(enriched.metadata.recordingId,undefined);
 assert.equal(enriched.metadata.year,'2020');
 assert.equal(enriched.metadata.lyricsId,12);
 assert.equal(enriched.metadata.lyrics,undefined);
 assert.ok(enriched.metadata.catalogArtwork);
 assert.equal(creditTitle('Young & Beautiful'),creditTitle('Young and Beautiful'));
 assert.equal(creditTitle('Young and Beautiful (original version)'),creditTitle('Young and Beautiful'));
 assert.notEqual(creditTitle('Young and Beautiful (remix)'),creditTitle('Young and Beautiful'));
 assert.equal(enriched.metadata.credits[0].role,'composer');
 assert.equal(enriched.metadata.credits[0].source,'https://musicbrainz.org/work/'+work);
 global.fetch=async url=>{
   if(url.includes('/work/?'))return Response.json({works:[{id:work,title:'Young and Beautiful'}]});
   return Response.json({id:work,title:'Young and Beautiful',relations:[{type:'performance',recording:{id}},{type:'writer',artist:{name:'Lana Del Rey'}},{type:'writer',artist:{name:'Rick Nowels'}}]});
 };
 const credits=await directWorkCredits({title:'Young & Beautiful'},[id]);
 assert.deepEqual(credits.map(x=>x.name),['Lana Del Rey','Rick Nowels']);
 assert.equal(await directWorkCredits({title:'Young & Beautiful'},[id],'Invented Writer'),null);
 assert.equal(await directWorkCredits({title:'Young & Beautiful'},[release]),null);
 console.log('Woodstock metadata identification and incomplete acoustic identity enrichment checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});

const catalogRows=[
 {kind:'song',trackId:1,trackName:'I Wanna Be Yours',artistName:'Arctic Monkeys',collectionName:'AM',trackTimeMillis:183000,primaryGenreName:'Alternative'},
 {kind:'song',trackId:2,trackName:'I Wanna Be Yours',artistName:'Arctic Monkeys',collectionName:'AM Deluxe',trackTimeMillis:183000},
 {kind:'song',trackId:3,trackName:'I Wanna Be Yours',artistName:'Another Artist',collectionName:'Other',trackTimeMillis:220000}
];
const titleOnly=hints({name:'I Wanna Be Yours.mp3',duration:183});
assert.equal(catalogCandidates(catalogRows,titleOnly).length,1);
assert.equal(catalogCandidates(catalogRows,titleOnly)[0].artist,'Arctic Monkeys');
assert.equal(catalogCandidates(catalogRows,titleOnly)[0].album,'');
assert.equal(catalogCandidates(catalogRows,{...titleOnly,duration:0}).length,2);
assert.equal(catalogCandidates(catalogRows,{...titleOnly,artist:'Wrong'}).length,0);
console.log('Woodstock title-only fallback checks passed');

const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const scripts=Array.from(html.matchAll(/<script>\s*([\s\S]*?)<\/script>/g),match=>match[1]).filter(source=>source.includes('function parseWriterHints('));
assert.equal(scripts.length,1,'Expected exactly one Woodstock player script');
const script=scripts[0];
new vm.Script(script);
const start=script.indexOf('function cleanIdentifyHint('),end=script.indexOf('function identificationChatSummary(',start);
assert.ok(start>=0&&end>start);
const track={file:{name:'Artist - Song (Official Video).mp3'},duration:200,lyrics:'private lyrics',cachedFingerprint:{fingerprint:'private fingerprint'}};
let prompt='',requests=0,modelReply=JSON.stringify({action:'search',title:'Song',artist:'Artist'});
const ctx=vm.createContext({identifyAI:{checked:true},aiSettings:()=>({enabled:true}),identifyAICooldown:0,identifyAIRequestTimes:[],tracks:[track],identifyStatus:{},labelOf:t=>t.file.name,normalizeVoiceText:s=>String(s).toLowerCase(),URLSearchParams,AbortSignal,
 callModel:async(system,input)=>{prompt=input;return modelReply;},
 fetch:async url=>{requests++;assert.ok(url.includes('title=Song'));return Response.json({status:'matched',metadata:{title:'Song',artist:'Artist',recordingId:id}});}
});
vm.runInContext(script.slice(start,end),ctx);
assert.equal(ctx.validateIdentifyAdvice('{"action":"recommend","candidate":3,"basis":"duration"}',2),null);
assert.equal(ctx.validateIdentifyAdvice('{"action":"search","title":"audio001"}',0),null);
assert.equal(ctx.validateIdentifyAdvice('{"action":"recommend","candidate":1,"basis":"invented"}',2),null);
assert.equal(ctx.validateIdentifyAdvice('{"action":"recommend","candidate":1,"basis":"duration"}',2).candidate,1);
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
assert.equal(ctx.parseIdentificationRequest('Identifica toda mi biblioteca con IA',normalize).action,'library');
assert.equal(ctx.parseIdentificationRequest('Identifica esta canción',normalize).action,'current');
assert.equal(ctx.parseIdentificationRequest('No identifiques mi biblioteca',normalize),null);
assert.equal(ctx.parseIdentificationRequest('Muestra el diagnóstico musical',normalize).action,'report');
(async()=>{
 const result=await ctx.adviseIdentification(track,{status:'unconfirmed'},{status:'unconfirmed'});
 assert.equal(result.status,'choices');
 assert.equal(result.candidates[0].recordingId,id);
 assert.equal(track.identifyAdvice.found,true);
 assert.equal(requests,1);
 assert.ok(!prompt.includes('private lyrics')&&!prompt.includes('private fingerprint'));
 const options=[{title:'Song',artist:'Artist',acousticScore:.83},{title:'Different',artist:'Other',acousticScore:.81}];
 modelReply=JSON.stringify({action:'recommend',candidate:2,basis:'duration'});
 const advised=await ctx.adviseIdentification(track,{status:'choices',candidates:options},{status:'choices'});
 assert.equal(advised.status,'choices');
 assert.equal(advised.candidates[0].title,'Song');
 assert.equal(track.identifyAdvice.candidate,2);
 assert.equal(requests,1);
 ctx.identifyAI.checked=false;
 const original={status:'unconfirmed'};
 assert.equal(await ctx.adviseIdentification(track,original,{status:'unconfirmed'}),original);
 console.log('Woodstock Gemini identification: private inputs, catalog verification, candidate bounds and commands passed');
})().catch(e=>{console.error(e);process.exitCode=1;});

const authorStart=script.indexOf('function musicAuthorNames('),authorEnd=script.indexOf('function validCreditSource(',authorStart);
assert.ok(authorStart>=0&&authorEnd>authorStart);
const authorCtx=vm.createContext({});
vm.runInContext(script.slice(authorStart,authorEnd),authorCtx);
assert.equal(authorCtx.musicAuthorNames({musicMetadata:{credits:[{role:'composer',name:'Lana Del Rey'},{role:'lyricist',name:'Rick Nowels'},{role:'lyricist',name:'Lana Del Rey'},{role:'producer',name:'Other'}]}}),'Lana Del Rey, Rick Nowels');
assert.equal(authorCtx.musicAuthorNames({musicMetadata:{credits:[{role:'producer',name:'Other'}]}}),'');
assert.equal(authorCtx.musicAuthorNames({musicMetadata:{composers:['Existing author']}}),'Existing author');
console.log('Woodstock author display regression passed');

const hintStart=script.indexOf('function parseWriterHints('),hintEnd=script.indexOf('function missingMusicFields(',hintStart);
assert.ok(hintStart>=0&&hintEnd>hintStart);
const hintCtx=vm.createContext({normalizeVoiceText:s=>String(s||'').toLowerCase().trim(),cleanIdentifyHint:s=>typeof s==='string'?s.trim():'',validCreditSource:s=>typeof s==='string'&&s.startsWith('https://musicbrainz.org/work/')});
vm.runInContext(script.slice(hintStart,hintEnd),hintCtx);
assert.equal(JSON.stringify(hintCtx.parseWriterHints('{"names":["A","a","B","C","D",42]}')),'["a","B","C"]');
assert.equal(JSON.stringify(hintCtx.parseWriterHints('invalid')),'[]');
assert.equal(JSON.stringify(hintCtx.parseWriterHints('{"name":"A"}')),'["A"]');
const verifiedSource='https://musicbrainz.org/work/'+work;
const merged=hintCtx.mergeVerifiedCredits([{role:'composer',name:'A'},{role:'lyricist',name:'B',source:verifiedSource}],[{role:'composer',name:'a',source:verifiedSource},{role:'producer',name:'C'}]);
assert.equal(merged.length,3);assert.equal(merged[0].source,verifiedSource);assert.equal(merged[1].name,'B');
console.log('Woodstock verified author merge and bounded hints passed');

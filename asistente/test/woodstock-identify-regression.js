'use strict';
const assert=require('node:assert/strict');
const {hints,selectRecording,compact,identify,catalogCandidates}=require('../server/woodstock-identify');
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
 console.log('Woodstock metadata identification checks passed');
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

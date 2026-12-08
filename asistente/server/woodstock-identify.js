'use strict';
// Only metadata queries leave the browser; no audio or private credentials.
const UA='WoodstockMusic/5.2.2 (https://github.com/JuanDavidSol/SolangeMiSol)';
const clean=(v,n=180)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):'';
const norm=v=>clean(v,300).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
function hints(input){
  const name=clean(input.name).replace(/\.(mp3|m4a|wav|ogg|flac|aac|opus)$/i,'').replace(/^\d{1,3}[ ._-]+/,'');
  const parts=name.split(/\s+[-–—]\s+/);
  const title=clean(input.title)||clean(parts.length===2?parts[1]:name);
  const artist=clean(input.artist)||clean(parts.length===2?parts[0]:'');
  const duration=Number(input.duration);
  return {title,artist,album:clean(input.album),duration:Number.isFinite(duration)&&duration>0&&duration<=3600?duration:0};
}
function artistName(r){return (r['artist-credit']||[]).map(a=>(a.name||a.artist?.name||'')+(a.joinphrase||'')).join('');}
function selectRecording(records,q){
  const candidates=(records||[]).filter(r=>uuid(r.id)&&norm(r.title)===norm(q.title)&&(!q.artist||norm(artistName(r))===norm(q.artist))&&(!q.duration||Number(r.length)>0&&Math.abs(r.length/1000-q.duration)<=4));
  // Without an artist, require duration and an unambiguous recording.
  if(!q.artist&&!q.duration)return null;
  if(q.album){
    const matching=candidates.filter(r=>(r.releases||[]).some(x=>norm(x.title)===norm(q.album)));
    if(matching.length===1)return matching[0];
    if(matching.length>1)return null;
  }
  return candidates.length===1?candidates[0]:null;
}
function catalogCandidates(records,q){
  const candidates=(records||[]).filter(r=>r.kind==='song'&&Number.isSafeInteger(r.trackId)&&norm(r.trackName)===norm(q.title)&&(!q.artist||norm(r.artistName)===norm(q.artist))&&(!q.duration||Math.abs(Number(r.trackTimeMillis)/1000-q.duration)<=5));
  const groups=new Map();
  for(const r of candidates){
    const key=norm(r.artistName)+'|'+norm(r.trackName);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  return [...groups.values()].map(rows=>{
    rows.sort((a,b)=>Math.abs(a.trackTimeMillis/1000-q.duration)-Math.abs(b.trackTimeMillis/1000-q.duration));
    const r=rows[0],albums=new Set(rows.map(x=>norm(x.collectionName)).filter(Boolean));
    const album=q.album?rows.find(x=>norm(x.collectionName)===norm(q.album))?.collectionName:albums.size===1?r.collectionName:'';
    return {title:clean(r.trackName),artist:clean(r.artistName),album:clean(album),genre:clean(r.primaryGenreName),year:'',source:'iTunes',catalogId:String(r.trackId),duration:r.trackTimeMillis/1000,composers:[]};
  }).filter(r=>r.artist&&r.title).slice(0,8);
}
async function catalogFallback(q){
  const response=await json('https://itunes.apple.com/search?'+new URLSearchParams({term:[q.title,q.artist].filter(Boolean).join(' '),media:'music',entity:'song',country:'US',limit:'50'}));
  const candidates=catalogCandidates(response?.results,q);
  if(candidates.length===1&&q.duration)return {status:'matched',metadata:candidates[0]};
  return {status:candidates.length?'choices':'unconfirmed',candidates};
}
function releaseFor(r,q){
  const releases=(r.releases||[]).filter(x=>uuid(x.id));
  if(q.album)return releases.find(x=>norm(x.title)===norm(q.album))||null;
  // Do not assert an album/version when there are multiple release titles.
  const titles=new Set(releases.map(x=>norm(x.title)).filter(Boolean));
  return titles.size===1?releases.find(x=>x.status==='Official')||releases[0]:null;
}
function compact(r,q){
  const release=releaseFor(r,q);
  const genre=(r.genres||r.tags||[]).filter(x=>x.count>0).sort((a,b)=>b.count-a.count)[0]?.name;
  return {title:clean(r.title),artist:clean(artistName(r)),album:clean(release?.title),genre:clean(genre),year:clean(release?.date||r['first-release-date'],10).slice(0,4),recordingId:r.id,releaseId:release?.id||'',source:'MusicBrainz',coverReference:release?'https://coverartarchive.org/release/'+release.id+'/front-250':'',composers:[]};
}
let mbQueue=Promise.resolve(),lastMB=0,mbBlockedUntil=0;
async function json(url,mb=false){
  const work=async()=>{
    if(mb&&Date.now()<mbBlockedUntil)throw Error('MusicBrainz temporalmente limitado');
    if(mb){const wait=Math.max(0,1100-(Date.now()-lastMB));if(wait)await new Promise(r=>setTimeout(r,wait));lastMB=Date.now();}
    const r=await fetch(url,{headers:{'User-Agent':UA,Accept:'application/json'},signal:AbortSignal.timeout(12000),redirect:'error'});
    if(r.status===404)return null;
    if(r.status===429||r.status===503){if(mb)mbBlockedUntil=Date.now()+Math.max(60000,(Number(r.headers.get('retry-after'))||0)*1000);throw Error('Proveedor limitado');}
    if(!r.ok)throw Error('Proveedor no disponible');
    return r.json();
  };
  if(!mb)return work();
  const next=mbQueue.then(work);mbQueue=next.catch(()=>{});return next;
}
const quote=v=>'"'+v.replace(/([\\"])/g,'\\$1')+'"';
const cache=new Map(),inflight=new Map();
async function lookupLyricsReference(metadata,q){
    // Require an exact signature and matching duration; never return a different recording.
    if(q.duration&&metadata.title&&metadata.artist){
      try{
        const lyrics=await json('https://lrclib.net/api/get?'+new URLSearchParams({track_name:metadata.title,artist_name:metadata.artist,...(metadata.album?{album_name:metadata.album}:{}),duration:String(Math.round(q.duration))}));
        if(lyrics&&norm(lyrics.trackName)===norm(metadata.title)&&norm(lyrics.artistName)===norm(metadata.artist)&&Math.abs(Number(lyrics.duration)-q.duration)<=2){
          metadata.lyricsId=Number.isSafeInteger(lyrics.id)?lyrics.id:null;
          metadata.instrumental=lyrics.instrumental===true;
          metadata.lyricsAvailable=Boolean(lyrics.syncedLyrics||lyrics.plainLyrics);
        }
      }catch{}
    }
}
async function identify(input){
  const q=hints(input),key=JSON.stringify(q);
  if(!q.title)return {status:'insufficient'};
  const old=cache.get(key);if(old&&old.until>Date.now())return old.value;
  if(inflight.has(key))return inflight.get(key);
  if(inflight.size>=20)return {status:'busy'};
  const promise=(async()=>{
    const query='recording:'+quote(q.title)+(q.artist?' AND artist:'+quote(q.artist):'');
    let data=null,mbError=false;
    try{data=await json('https://musicbrainz.org/ws/2/recording/?'+new URLSearchParams({query,fmt:'json',limit:'50'}),true);}catch{mbError=true;}
    const found=selectRecording(data?.recordings,q);
    if(!found){
      let fallback=null;
      try{fallback=await catalogFallback(q);}catch{}
      if(fallback?.status==='matched'){
        await lookupLyricsReference(fallback.metadata,q);
        return fallback;
      }
      const candidates=(data?.recordings||[]).filter(r=>uuid(r.id)&&norm(r.title)===norm(q.title)&&(!q.artist||norm(artistName(r))===norm(q.artist))&&(!q.duration||!r.length||Math.abs(r.length/1000-q.duration)<=10)).sort((a,b)=>Math.abs((a.length||0)/1000-q.duration)-Math.abs((b.length||0)/1000-q.duration)).slice(0,8).map(r=>({...compact(r,q),duration:Number(r.length)/1000||0,version:clean(r.disambiguation)}));
      if(candidates.length)return {status:'choices',candidates};
      if(fallback?.candidates?.length)return fallback;
      if(mbError&&!fallback)return {status:'unavailable'};
      return {status:'unconfirmed'};
    }
    const metadata=compact(found,q);
    // Recording-work relationship can point to a composition; never invent credits.
    try{
      const detail=await json('https://musicbrainz.org/ws/2/recording/'+found.id+'?inc=work-rels&fmt=json',true);
      const works=(detail?.relations||[]).filter(x=>x.type==='performance'&&uuid(x.work?.id));
      if(works.length===1){
        const work=await json('https://musicbrainz.org/ws/2/work/'+works[0].work.id+'?inc=artist-rels&fmt=json',true);
        metadata.composers=[...new Set((work?.relations||[]).filter(x=>['composer','writer','lyricist'].includes(x.type)&&x.artist?.name).map(x=>clean(x.artist.name)))].slice(0,20);
      }
    }catch{}
    await lookupLyricsReference(metadata,q);
    return {status:'matched',metadata};
  })().then(value=>{if(cache.size>=500)cache.delete(cache.keys().next().value);if(value.status!=='unavailable'&&value.status!=='busy')cache.set(key,{value,until:Date.now()+(value.status==='matched'?86400000:300000)});return value;}).finally(()=>inflight.delete(key));
  inflight.set(key,promise);return promise;
}
async function handle(req,res,url,reply){
  if(url.pathname!=='/api/sonora/identify'||req.method!=='GET')return false;
  try{
    const q=Object.fromEntries(['name','title','artist','album','duration'].map(k=>[k,url.searchParams.get(k)]));
    return reply(res,200,await identify(q));
  }catch{return reply(res,503,{status:'unavailable',error:'Identificación externa temporalmente no disponible.'});}
}
async function enrichAcoustic(identity,duration){
  let metadata={...identity};
  if(uuid(identity.recordingId)){
    try{
      const detail=await json('https://musicbrainz.org/ws/2/recording/'+identity.recordingId+'?inc=artist-credits+releases+genres+work-rels&fmt=json',true);
      if(detail?.id===identity.recordingId){
        const info=compact(detail,{});
        metadata={...metadata,...info,title:info.title||identity.title,artist:info.artist||identity.artist,source:'AcoustID + MusicBrainz'};
        const works=(detail.relations||[]).filter(x=>x.type==='performance'&&uuid(x.work?.id));
        if(works.length===1){
          const work=await json('https://musicbrainz.org/ws/2/work/'+works[0].work.id+'?inc=artist-rels&fmt=json',true);
          metadata.composers=[...new Set((work?.relations||[]).filter(x=>['composer','writer','lyricist'].includes(x.type)&&x.artist?.name).map(x=>clean(x.artist.name)))].slice(0,20);
        }
      }
    }catch{}
  }
  // An acoustic song identity can be certain while the specific release is not.
  if(!metadata.album)try{
    const fallback=await catalogFallback({title:metadata.title,artist:metadata.artist,duration});
    if(fallback.status==='matched'){
      const m=fallback.metadata;
      if(m.album)metadata.album=m.album;
      if(m.genre&&!metadata.genre)metadata.genre=m.genre;
      metadata.catalogId=m.catalogId;
    }
  }catch{}
  await lookupLyricsReference(metadata,{duration});
  return metadata;
}
module.exports={handle,hints,selectRecording,compact,identify,norm,catalogCandidates,enrichAcoustic};

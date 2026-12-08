'use strict';
// Only metadata queries leave the browser; no audio or private credentials.
const UA='WoodstockMusic/5.3.5 (https://github.com/JuanDavidSol/SolangeMiSol)';
const clean=(v,n=180)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):'';
const norm=v=>clean(v,300).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Normalize known aliases and collaboration credits without matching unrelated performers.
function artistParts(v){
  return clean(v,300).replace(/\bC\s*13\b/gi,'Calle 13').split(/\s*(?:&|,|;|\bfeat\.?\s*|\bft\.?\s*|\bfeaturing\b|\bwith\b|\bcon\b|\s+y\s+)\s*/i).map(norm).filter(Boolean);
}
function artistCompatible(a,b){
  if(norm(a)===norm(b)&&norm(a))return true;
  const x=artistParts(a),y=artistParts(b);
  return Boolean(x.length&&y.length&&x[0]===y[0]&&(x.every(p=>y.includes(p))||y.every(p=>x.includes(p))));
}
function artistQuery(v){const p=artistParts(v);return p[0]||clean(v);}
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
  const candidates=(records||[]).filter(r=>uuid(r.id)&&norm(r.title)===norm(q.title)&&(!q.artist||artistCompatible(artistName(r),q.artist))&&(!q.duration||Number(r.length)>0&&Math.abs(r.length/1000-q.duration)<=4));
  // Without an artist, require duration and an unambiguous recording.
  if(!q.artist&&!q.duration)return null;
  if(q.album){
    const matching=candidates.filter(r=>(r.releases||[]).some(x=>norm(x.title)===norm(q.album)));
    if(matching.length===1)return matching[0];
    if(matching.length>1)return null;
  }
  return candidates.length===1?candidates[0]:null;
}
function validArtwork(v){
  if(typeof v!=='string'||v.length>500)return '';
  try{const u=new URL(v);return u.protocol==='https:'&&/^is\d+(?:-ssl)?\.mzstatic\.com$/.test(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&/\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname)?u.href:'';}catch{return '';}
}
function catalogCandidates(records,q){
  const candidates=(records||[]).filter(r=>r.kind==='song'&&Number.isSafeInteger(r.trackId)&&norm(r.trackName)===norm(q.title)&&(!q.artist||artistCompatible(r.artistName,q.artist))&&(!q.duration||Math.abs(Number(r.trackTimeMillis)/1000-q.duration)<=5));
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
    const years=new Set(rows.map(x=>clean(x.releaseDate,10).slice(0,4)).filter(x=>/^\d{4}$/.test(x)));
    const artwork=rows.find(x=>album&&norm(x.collectionName)===norm(album)&&validArtwork(x.artworkUrl100))||rows.find(x=>validArtwork(x.artworkUrl100));
    return {title:clean(r.trackName),artist:clean(r.artistName),album:clean(album),genre:clean(r.primaryGenreName),year:years.size===1?[...years][0]:'',catalogArtwork:validArtwork(artwork?.artworkUrl100),source:'iTunes',catalogId:String(r.trackId),duration:r.trackTimeMillis/1000,composers:[]};
  }).filter(r=>r.artist&&r.title).slice(0,8);
}
async function catalogFallback(q){
  const response=await json('https://itunes.apple.com/search?'+new URLSearchParams({term:[q.title,artistQuery(q.artist)].filter(Boolean).join(' '),media:'music',entity:'song',country:'US',limit:'50'}));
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
function compatibleLyrics(row,metadata,duration){
  return Number.isSafeInteger(row?.id)&&row.id>0&&norm(row.trackName)===norm(metadata.title)&&artistCompatible(row.artistName,metadata.artist)&&Number.isFinite(Number(row.duration))&&Math.abs(Number(row.duration)-duration)<=3;
}
async function lookupLyricsReference(metadata,q){
  if(!q.duration||!metadata.title||!metadata.artist)return;
  const artists=[...new Set([metadata.artist,artistQuery(metadata.artist)])];
  let rows=[];
  for(const artist of artists){
    try{
      const response=await json('https://lrclib.net/api/get?'+new URLSearchParams({track_name:metadata.title,artist_name:artist,duration:String(Math.round(q.duration))}));
      if(compatibleLyrics(response,metadata,q.duration))rows.push(response);
    }catch{}
    if(rows.some(r=>r.syncedLyrics))break;
  }
  if(!rows.some(r=>r.syncedLyrics))try{
    const result=await json('https://lrclib.net/api/search?'+new URLSearchParams({track_name:metadata.title,artist_name:artistQuery(metadata.artist)}));
    if(Array.isArray(result))rows.push(...result.filter(r=>compatibleLyrics(r,metadata,q.duration)));
  }catch{}
  rows=rows.filter(r=>r.syncedLyrics||r.plainLyrics||r.instrumental===true);
  rows.sort((a,b)=>Number(Boolean(b.syncedLyrics))-Number(Boolean(a.syncedLyrics))||Math.abs(a.duration-q.duration)-Math.abs(b.duration-q.duration));
  const lyrics=rows[0];if(!lyrics)return;
  metadata.lyricsId=lyrics.id;metadata.instrumental=lyrics.instrumental===true;
  metadata.lyricsAvailable=Boolean(lyrics.syncedLyrics||lyrics.plainLyrics);
}
async function identify(input){
  const q=hints(input),key=JSON.stringify(q);
  if(!q.title)return {status:'insufficient'};
  const old=cache.get(key);if(old&&old.until>Date.now())return old.value;
  if(inflight.has(key))return inflight.get(key);
  if(inflight.size>=20)return {status:'busy'};
  const promise=(async()=>{
    const query='recording:'+quote(q.title)+(q.artist?' AND artist:'+quote(artistQuery(q.artist)):'');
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
      const candidates=(data?.recordings||[]).filter(r=>uuid(r.id)&&norm(r.title)===norm(q.title)&&(!q.artist||artistCompatible(artistName(r),q.artist))&&(!q.duration||!r.length||Math.abs(r.length/1000-q.duration)<=10)).sort((a,b)=>Math.abs((a.length||0)/1000-q.duration)-Math.abs((b.length||0)/1000-q.duration)).slice(0,8).map(r=>({...compact(r,q),duration:Number(r.length)/1000||0,version:clean(r.disambiguation)}));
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
const enrichCache=new Map(),enrichInflight=new Map();
const creditTitle=v=>norm(clean(v).replace(/&/g,' and ').replace(/\s*\((?:original version|album version|single version)\)\s*$/i,''));
function compatibleRecording(r,q){
  return uuid(r?.id)&&creditTitle(r.title)===creditTitle(q.title)&&artistCompatible(artistName(r),q.artist)&&(!r.length||Math.abs(r.length/1000-q.duration)<=5);
}
function structuredCredits(relations,source,allowed){
  const rows=[];
  for(const rel of relations||[]){
    const role=rel.type,name=clean(rel.artist?.name);
    if(!allowed.includes(role)||!name)continue;
    if(!rows.some(x=>x.role===role&&norm(x.name)===norm(name)))rows.push({role,name,source});
  }
  return rows.slice(0,30);
}
function applyCredits(metadata,credits){
  if(!credits?.length)return;
  metadata.credits=[...(metadata.credits||[]),...credits].filter((r,i,a)=>a.findIndex(x=>x.role===r.role&&norm(x.name)===norm(r.name))===i).slice(0,30);
  const authors=metadata.credits.filter(x=>['writer','composer','lyricist'].includes(x.role)).map(x=>x.name);
  if(authors.length)metadata.composers=[...new Set(authors)];
}
async function directWorkCredits(q,ids,hint=''){
  const title=clean(q.title),safeIds=[...new Set(ids.filter(uuid))].slice(0,15);
  if(!safeIds.length)return null;
  // Search by recording identifiers, never by performer in the work's writer field.
  const rid='('+safeIds.map(id=>'rid:'+id).join(' OR ')+')';
  const search=await json('https://musicbrainz.org/ws/2/work/?'+new URLSearchParams({query:rid,fmt:'json',limit:'30'}),true);
  const candidates=(search?.works||[]).filter(w=>uuid(w.id)&&creditTitle(w.title)===creditTitle(title));
  if(candidates.length!==1)return null;
  const work=await json('https://musicbrainz.org/ws/2/work/'+candidates[0].id+'?inc=artist-rels+recording-rels&fmt=json',true);
  if(work?.id!==candidates[0].id||creditTitle(work.title)!==creditTitle(title))return null;
  const linked=(work.relations||[]).filter(x=>x.type==='performance'&&safeIds.includes(x.recording?.id));
  if(!linked.length)return null;
  const credits=structuredCredits(work.relations,'https://musicbrainz.org/work/'+work.id,['writer','composer','lyricist']);
  return credits.length&&(!hint||credits.some(x=>norm(x.name)===norm(hint)))?credits:null;
}
async function wikidataCredits(q){
  // Exact title and performer labels; no inferred or model-generated credits.
  const title=JSON.stringify(q.title),artist=JSON.stringify(q.artist);
  const query='SELECT DISTINCT ?song ?role ?name WHERE { ?song rdfs:label '+title+'@en; wdt:P175 ?performer. ?performer rdfs:label '+artist+'@en. VALUES (?property ?role) {(wdt:P86 "composer")(wdt:P676 "lyricist")(wdt:P50 "writer")} ?song ?property ?person. ?person rdfs:label ?name. FILTER(LANG(?name)="en") } LIMIT 40';
  const response=await json('https://query.wikidata.org/sparql?'+new URLSearchParams({query,format:'json'}));
  const rows=response?.results?.bindings||[],ids=new Set(rows.map(r=>r.song?.value));
  if(!rows.length||ids.size!==1)return [];
  const id=[...ids][0]?.match(/^https?:\/\/www\.wikidata\.org\/entity\/(Q\d+)$/)?.[1];if(!id)return [];
  return rows.filter(r=>['composer','lyricist','writer'].includes(r.role?.value)&&clean(r.name?.value)).map(r=>({role:r.role.value,name:clean(r.name.value),source:'https://www.wikidata.org/wiki/'+id})).slice(0,30);
}
async function creditsFor(detail){
  const works=[...new Set((detail?.relations||[]).filter(x=>x.type==='performance'&&uuid(x.work?.id)).map(x=>x.work.id))];
  if(works.length!==1)return null;
  const work=await json('https://musicbrainz.org/ws/2/work/'+works[0]+'?inc=artist-rels&fmt=json',true);
  const composers=[...new Set((work?.relations||[]).filter(x=>['composer','writer','lyricist'].includes(x.type)&&x.artist?.name).map(x=>clean(x.artist.name)))].slice(0,20);
  const credits=structuredCredits(work?.relations,'https://musicbrainz.org/work/'+works[0],['writer','composer','lyricist']);
  return composers.length?{workId:works[0],composers,credits}:null;
}
async function enrichKnown(input){
  const q=hints(input),id=uuid(input.recordingId)?input.recordingId:'',writerHint=clean(input.writerHint,100);
  if(!q.title||!q.artist||!q.duration)return {status:'insufficient'};
  const key=JSON.stringify([q,id,writerHint]),old=enrichCache.get(key);
  if(old&&old.until>Date.now())return old.value;
  if(enrichInflight.has(key))return enrichInflight.get(key);
  if(enrichInflight.size>=6)return {status:'busy'};
  const task=(async()=>{
    const metadata={title:q.title,artist:q.artist};let detail=null,rows=[],errors=0;
    if(id)try{
      const candidate=await json('https://musicbrainz.org/ws/2/recording/'+id+'?inc=artist-credits+releases+genres+work-rels+artist-rels&fmt=json',true);
      if(compatibleRecording(candidate,q))detail=candidate;
    }catch{errors++;}
    if(!detail)try{
      const variants=[q.title,q.title.replace(/\band\b/gi,'&'),q.title.replace(/&/g,'and')];
      const query='('+[...new Set(variants)].map(v=>'recording:'+quote(v)).join(' OR ')+') AND artist:'+quote(artistQuery(q.artist));
      const response=await json('https://musicbrainz.org/ws/2/recording/?'+new URLSearchParams({query,fmt:'json',limit:'50'}),true);
      rows=(response?.recordings||[]).filter(r=>compatibleRecording(r,q)&&Number(r.length)>0);
    }catch{errors++;}
    if(detail){
      const info=compact(detail,q);
      for(const field of ['album','genre','year','releaseId','coverReference'])if(info[field])metadata[field]=info[field];
      try{const credits=await creditsFor(detail);if(credits)applyCredits(metadata,credits.credits);}catch{errors++;}
      applyCredits(metadata,structuredCredits(detail.relations,'https://musicbrainz.org/recording/'+detail.id,['producer']));
    }else if(rows.length){
      // An acoustic identity can refer to several recordings. Do not assign a guessed recording ID.
      const dates=rows.map(r=>clean(r['first-release-date'],10).slice(0,4)).filter(x=>/^\d{4}$/.test(x));
      if(dates.length===rows.length&&new Set(dates).size===1)metadata.year=dates[0];
      const genres=rows.map(r=>compact(r,q).genre).filter(Boolean);
      if(genres.length&&new Set(genres.map(norm)).size===1)metadata.genre=genres[0];
      // Require a single work across all compatible recordings, not a majority vote.
      if(rows.length<=3){
        try{
          const details=[];
          for(const row of rows){
            const d=await json('https://musicbrainz.org/ws/2/recording/'+row.id+'?inc=artist-credits+releases+genres+work-rels+artist-rels&fmt=json',true);
            if(compatibleRecording(d,q))details.push(d);
          }
          const works=details.map(d=>[...new Set((d.relations||[]).filter(x=>x.type==='performance'&&uuid(x.work?.id)).map(x=>x.work.id))]);
          if(details.length===rows.length&&works.every(w=>w.length===1)&&new Set(works.flat()).size===1){
            const credits=await creditsFor(details[0]);if(credits)applyCredits(metadata,credits.credits);
          }
          const releases=details.map(d=>releaseFor(d,q));
          if(releases.length===rows.length&&releases.every(Boolean)&&new Set(releases.map(r=>r.id)).size===1){
            metadata.releaseId=releases[0].id;metadata.album=clean(releases[0].title);metadata.coverReference='https://coverartarchive.org/release/'+metadata.releaseId+'/front-250';
          }
        }catch{errors++;}
      }
    }
    if(!metadata.composers?.length)try{applyCredits(metadata,await directWorkCredits(q,detail?[detail.id]:rows.map(r=>r.id),writerHint));}catch{errors++;}
    if(!metadata.composers?.length&&!writerHint)try{applyCredits(metadata,await wikidataCredits(q));}catch{errors++;}
    try{
      const fallback=await catalogFallback(q);
      if(fallback.status==='matched'){
        for(const field of ['album','genre','year','catalogId','catalogArtwork'])if(!metadata[field]&&fallback.metadata[field])metadata[field]=fallback.metadata[field];
      }
    }catch{errors++;}
    await lookupLyricsReference(metadata,q);
    const fields=Object.keys(metadata).filter(k=>!['title','artist'].includes(k));
    return {status:fields.length?'enriched':errors?'unavailable':'unconfirmed',metadata};
  })().then(value=>{
    if(enrichCache.size>=200)enrichCache.delete(enrichCache.keys().next().value);
    enrichCache.set(key,{value,until:Date.now()+(value.status==='enriched'?900000:60000)});return value;
  }).finally(()=>enrichInflight.delete(key));
  enrichInflight.set(key,task);return task;
}
async function handleEnrich(req,res,url,reply){
  if(req.method!=='GET')return reply(res,405,{error:'Método no permitido.'});
  try{return reply(res,200,await enrichKnown(Object.fromEntries(['title','artist','album','duration','recordingId','writerHint'].map(k=>[k,url.searchParams.get(k)]))));}
  catch{return reply(res,503,{status:'unavailable'});}
}
async function compareAcousticCatalog(rows,duration){
  const groups=new Map();
  for(const r of rows.slice(0,8)){const key=norm(r.title);if(!groups.has(key))groups.set(key,r.title);}
  const titles=[...groups.entries()].slice(0,6);
  const results=new Map(await Promise.all(titles.map(async ([key,title])=>{
    try{const response=await json('https://itunes.apple.com/search?'+new URLSearchParams({term:title,media:'music',entity:'song',country:'US',limit:'50'}));return [key,Array.isArray(response?.results)?response.results:null];}
    catch{return [key,null];}
  })));
  return rows.map(r=>{
    const records=results.get(norm(r.title));
    if(!records)return r;
    const compatible=records.filter(x=>x.kind==='song'&&Number.isSafeInteger(x.trackId)&&norm(x.trackName)===norm(r.title)&&norm(x.artistName)===norm(r.artist)&&Math.abs(Number(x.trackTimeMillis)/1000-duration)<=5);
    const distinct=new Set(compatible.map(x=>x.trackId));
    const dates=compatible.map(x=>clean(x.releaseDate,10)).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
    return {...r,catalogEvidence:{checked:true,matched:distinct.size>0,firstRelease:dates[0]||'',source:'iTunes'}};
  });
}
async function enrichAcoustic(identity,duration){
  let metadata={...identity};
  if(uuid(identity.recordingId)){
    try{
      const detail=await json('https://musicbrainz.org/ws/2/recording/'+identity.recordingId+'?inc=artist-credits+releases+genres+work-rels+artist-rels&fmt=json',true);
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
      if(m.year&&!metadata.year)metadata.year=m.year;
      if(m.catalogArtwork)metadata.catalogArtwork=m.catalogArtwork;
    }
  }catch{}
  await lookupLyricsReference(metadata,{duration});
  return metadata;
}
module.exports={artistCompatible,compatibleLyrics,compareAcousticCatalog,handle,handleEnrich,hints,selectRecording,compact,identify,norm,catalogCandidates,enrichAcoustic,enrichKnown,validArtwork,creditTitle,structuredCredits,directWorkCredits};

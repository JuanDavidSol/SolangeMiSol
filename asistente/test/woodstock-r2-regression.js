'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {Readable,Writable}=require('node:stream');
const {once}=require('node:events');
process.env.WOODSTOCK_R2_ACCOUNT_ID='0123456789abcdef0123456789abcdef';
process.env.WOODSTOCK_R2_BUCKET='woodstock-music';
process.env.WOODSTOCK_R2_ACCESS_KEY_ID='test-access';
process.env.WOODSTOCK_R2_SECRET_ACCESS_KEY='test-secret';
const store=require('../server/woodstock-r2');
assert.equal(store.enabled,true);
const cfg={account:process.env.WOODSTOCK_R2_ACCOUNT_ID,bucket:'woodstock-music',access:'test-access',secret:'test-secret'};
const signed=store.sign(cfg,'GET','',{'list-type':'2','continuation-token':'a+b /='},Buffer.alloc(0),{},new Date('2026-01-01T00:00:00Z'));
assert.equal(signed.url,'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/woodstock-music?continuation-token=a%2Bb%20%2F%3D&list-type=2');
assert.ok(signed.headers.authorization.includes('20260101/auto/s3/aws4_request'));
assert.ok(signed.headers.authorization.includes('SignedHeaders=host;x-amz-content-sha256;x-amz-date'));
const xml=(objects,next)=>'<ListBucketResult>'+objects.map(o=>'<Contents><Key>'+encodeURIComponent(o.key)+'</Key><Size>'+o.size+'</Size></Contents>').join('')+'<IsTruncated>'+Boolean(next)+'</IsTruncated>'+(next?'<NextContinuationToken>'+next+'</NextContinuationToken>':'')+'</ListBucketResult>';
assert.equal(store.parsePage(xml([{key:'audio/a b',size:5}],'abc')).objects[0].key,'audio/a b');
assert.throws(()=>store.parsePage('<Error/>'));
assert.equal(store.checkQuota([{size:7}],3,10),true);
assert.equal(store.checkQuota([{size:7}],4,10),false);
assert.equal(store.safeName('../song.mp3'),'song.mp3');
assert.deepEqual(store.byteRange('bytes=0-3',10),{start:0,end:3});
assert.deepEqual(store.byteRange('bytes=4-',10),{start:4,end:9});
assert.deepEqual(store.byteRange('bytes=-3',10),{start:7,end:9});
assert.deepEqual(store.byteRange('bytes=8-30',10),{start:8,end:9});
assert.equal(store.byteRange('bytes=10-',10),false);
assert.equal(store.byteRange('bytes=0-1,3-5',10),false);
assert.equal(store.byteRange('bytes=-0',10),false);
assert.equal(store.byteRange(undefined,10),null);
const connectId='a'.repeat(64),favoriteKey='fav:'+connectId;
const first=store.mergeConnectEntries({},[{key:favoriteKey,base:0,value:true}]);
assert.equal(first.entries[favoriteKey].version,1);
const concurrent=store.mergeConnectEntries(first.entries,[{key:favoriteKey,base:0,value:false},{key:'pref:repeat',base:0,value:'all'}]);
assert.deepEqual(concurrent.conflicts,[favoriteKey]);
assert.equal(concurrent.entries[favoriteKey].value,true);
assert.equal(concurrent.entries['pref:repeat'].value,'all');
const resolved=store.mergeConnectEntries(concurrent.entries,[{key:favoriteKey,base:1,value:false}]);
assert.equal(resolved.entries[favoriteKey].version,2);
assert.equal(store.mergeConnectEntries(resolved.entries,[{key:favoriteKey,base:0,value:false}]).changed,false);
assert.equal(store.sanitizeConnectEntry('password','secret'),undefined);
assert.equal(store.sanitizeConnectEntry('queue',['bad']),undefined);
assert.deepEqual(store.sanitizeConnectEntry('lyric:'+connectId,{signature:'abc:10',delay:.5,times:[1,2]}).times,[1,2]);
assert.equal(store.sanitizeConnectEntry('lyric:'+connectId,{signature:'abc:10',delay:.5,times:[2,1]}),undefined);


const objects=new Map();
let listCalls=0,lastPrefix='';
global.fetch=async (uri,opts)=>{
  const u=new URL(uri),key=decodeURIComponent(u.pathname.replace(/^\/woodstock-music\/?/,'')); 
  assert.equal(u.hostname,cfg.account+'.r2.cloudflarestorage.com');
  assert.ok(opts.headers.authorization.includes('Credential=test-access/'));
  if(opts.method==='GET'&&!key){
    listCalls++;
    const prefix=u.searchParams.get('prefix')||'';lastPrefix=prefix;
    const rows=[...objects].filter(([key])=>key.startsWith(prefix)).map(([key,body])=>({key,size:body.length}));
    if(rows.length>1&&!u.searchParams.has('continuation-token'))return new Response(xml(rows.slice(0,1),'next'));
    return new Response(xml(rows.length>1?rows.slice(1):rows,null));
  }
  if(opts.method==='PUT'){if(key.startsWith('audio/'))assert.equal(opts.headers['if-none-match'],'*');objects.set(key,Buffer.from(opts.body));return new Response(null,{status:200});}
  if(opts.method==='DELETE'){objects.delete(key);return new Response(null,{status:204});}
  if(opts.method==='GET'&&objects.has(key)){const body=objects.get(key);if(opts.headers.range){const m=/^bytes=(\d+)-(\d+)$/.exec(opts.headers.range);assert.ok(m);const part=body.subarray(+m[1],+m[2]+1);return new Response(part,{status:206,headers:{'content-length':String(part.length),'content-range':'bytes '+m[1]+'-'+m[2]+'/'+body.length}});}return new Response(body,{headers:{'content-length':String(body.length)}});}
  return new Response(null,{status:404});
};
function req(method,body){const r=Readable.from(body?[body]:[]);r.method=method;r.headers={'content-length':String(body?.length||0)};return r;}
function reply(res,code,payload){res.code=code;res.payload=payload;return payload;}
async function call(method,endpoint,body){const res={};await store.handle(req(method,body),res,new URL('https://example.test/api/sonora/r2/'+endpoint),reply);return res;}
(async()=>{
  assert.equal((await store.verify()).verified,true);
  const audio=Buffer.from('test audio');
  const upload=await call('POST','tracks?name=Song%20%C3%A1.mp3',audio);
  assert.equal(upload.code,201);
  assert.equal(upload.payload.track.id,crypto.createHash('sha256').update(audio).digest('hex'));
  const duplicate=await call('POST','tracks?name=Other.mp3',audio);
  assert.equal(duplicate.payload.skipped,true);
  assert.equal(objects.size,1);
  objects.set('metadata/extra.json',Buffer.from('abc'));
  const usage=await call('GET','usage');
  assert.equal(usage.payload.bytes,audio.length+3);
  assert.equal(usage.payload.tracks,1);
  assert.ok(listCalls>4);
  const list=await call('GET','tracks');
  assert.equal(list.payload[0].name,'Song á.mp3');
  assert.equal('key' in list.payload[0],false);
  const chunks=[];
  const out=new Writable({write(chunk,encoding,cb){chunks.push(chunk);cb();}});
  out.writeHead=(status,headers)=>{out.status=status;out.headers=headers;out.headersSent=true;};
  await store.handle(req('GET'),out,new URL('https://example.test/api/sonora/r2/tracks/'+upload.payload.track.id+'/audio'),reply);
  assert.equal(out.status,200);
  assert.deepEqual(Buffer.concat(chunks),audio);
  const partial=[];
  const streamOut=new Writable({write(chunk,encoding,cb){partial.push(chunk);cb();}});
  streamOut.writeHead=(status,headers)=>{streamOut.status=status;streamOut.headers=headers;streamOut.headersSent=true;};
  const streamReq=req('GET');streamReq.headers.range='bytes=2-5';
  await store.handle(streamReq,streamOut,new URL('https://example.test/api/sonora/r2/stream/'+upload.payload.track.id),reply);
  assert.equal(streamOut.status,206);
  assert.equal(streamOut.headers['Content-Range'],'bytes 2-5/'+audio.length);
  assert.deepEqual(Buffer.concat(partial),audio.subarray(2,6));
  assert.equal(lastPrefix,'audio/'+upload.payload.track.id+'-');

  assert.equal((await call('POST','tracks?name=bad.exe',audio)).code,415);
  const metadataPath='tracks/'+upload.payload.track.id+'/metadata';
  const metadata=await call('PUT',metadataPath,Buffer.from(JSON.stringify({title:'Song',artist:'Artist',lyrics:'My authorized lyrics',secret:'not saved'})));
  assert.equal(metadata.code,200);
  const retrieved=await call('GET',metadataPath);
  assert.equal(retrieved.payload.title,'Song');
  assert.equal(retrieved.payload.secret,undefined);
  assert.equal(retrieved.payload.lyrics,'My authorized lyrics');
  assert.equal((await call('PUT','tracks/'+'0'.repeat(64)+'/metadata',Buffer.from('{}'))).code,404);
  const deletePath='tracks/'+upload.payload.track.id;
  assert.equal((await call('DELETE',deletePath)).code,400);
  assert.equal((await call('GET','tracks')).payload.length,1);
  const deleteReq=req('DELETE');deleteReq.headers['x-woodstock-confirm-delete']='1';
  const deleted={};
  await store.handle(deleteReq,deleted,new URL('https://example.test/api/sonora/r2/'+deletePath),reply);
  assert.equal(deleted.code,200);assert.equal(deleted.payload.deleted,1);
  assert.equal((await call('GET','tracks')).payload.length,0);
  assert.equal(objects.has('metadata/'+upload.payload.track.id+'.json'),false);
  assert.equal(objects.has('metadata/extra.json'),true);
  console.log('Woodstock R2 private adapter checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});

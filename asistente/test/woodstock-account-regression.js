'use strict';
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {createAccountGateway}=require('../server/woodstock-accounts');
async function testAccounts(){
 const origin='https://example.test',url='https://test.supabase.co';
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
 const emails=['one@example.invalid','two@example.invalid'];
 const profiles=ids.map((user_id,i)=>({user_id,slot:i+1,display_name:'User '+(i+1),avatar_jpeg:null}));
 const env={WOODSTOCK_ACCOUNT_URL:url,WOODSTOCK_ACCOUNT_PUBLIC_KEY:'sb_publishable_test_key_only_for_tests',WOODSTOCK_ACCOUNT_ORIGIN:origin,WOODSTOCK_MEMORY_STORE_KEY:'f'.repeat(64)};
 let now=Date.now(),calls=[],rows=[],pendingEmail=null,passwords=['FirstPassword123','SecondPassword123'];
 const mockGeminiKey='AQ.synthetic_gemini_key_only_for_test';let geminiCalls=0;
 const response=(payload,status=200)=>({ok:status<400,status,text:async()=>payload===null?'':JSON.stringify(payload)});
 const fake=async(uri,o)=>{
  const p=new URL(uri),b=o.body?JSON.parse(o.body):null,token=o.headers.Authorization?.slice(7),i=['mock-token-1','mock-token-2'].indexOf(token);
  if(p.origin==='https://generativelanguage.googleapis.com'){
    geminiCalls++;assert.equal(o.headers['x-goog-api-key'],mockGeminiKey);assert.equal(o.redirect,'error');
    if(p.pathname==='/v1beta/models')return response({models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']}]});
    assert.equal(p.pathname,'/v1beta/models/gemini-test:generateContent');assert.equal(b.contents[0].parts[0].text,'test');
    return response({candidates:[{content:{parts:[{text:'OK'}]}}]});
  }
  calls.push({path:p.pathname,method:o.method,token,body:b});
  if(p.pathname==='/rest/v1/woodstock_account_directory'){assert.equal(o.headers['x-woodstock-store-key'],env.WOODSTOCK_MEMORY_STORE_KEY);const n=Number(p.searchParams.get('slot').slice(3))-1;return response([{slot:n+1,user_id:ids[n],email:emails[n],display_name:profiles[n].display_name,avatar_jpeg:profiles[n].avatar_jpeg}]);}
  if(p.pathname==='/auth/v1/token'){const n=emails.indexOf(b.email);return n>=0&&b.password===passwords[n]?response({access_token:'mock-token-'+(n+1),expires_in:3600}):response(null,400);}
  if(p.pathname==='/auth/v1/recover')return response({});
  if(p.pathname==='/auth/v1/verify'&&b.type==='email_change'){if(!pendingEmail||b.token!=='123456'||![pendingEmail.old,pendingEmail.next].includes(b.email))return response(null,400);pendingEmail.done.add(b.email);if(pendingEmail.done.size===2){emails[pendingEmail.i]=pendingEmail.next;pendingEmail=null;}return response({});}
  if(p.pathname==='/auth/v1/verify'){const n=emails.indexOf(b.email);return n>=0&&b.type==='recovery'&&b.token==='123456'?response({access_token:'mock-token-'+(n+1),expires_in:3600}):response(null,400);}
  if(i<0)return response(null,401);
  if(p.pathname==='/auth/v1/user'){if(o.method==='PUT'){if(b.email)pendingEmail={i,old:emails[i],next:b.email,done:new Set()};else passwords[i]=b.password;return response({id:ids[i]});}return response({id:ids[i],email:emails[i],email_confirmed_at:'2026-01-01'});}
  if(p.pathname==='/auth/v1/logout')return response(null,204);
  if(p.pathname==='/rest/v1/woodstock_accounts'){
    assert.equal(p.searchParams.get('user_id'),'eq.'+ids[i]);
    if(o.method==='PATCH')Object.assign(profiles[i],b);return response([profiles[i]]);
  }
  if(p.pathname==='/rest/v1/woodstock_private_memory'){
    if(o.method==='POST'){assert.equal(b.user_id,ids[i]);const exists=rows.some(r=>r.user_id===b.user_id&&r.kind===b.kind);if(exists&&!p.searchParams.has('on_conflict'))return response(null,409);rows=rows.filter(r=>r.user_id!==b.user_id||r.kind!==b.kind);rows.push(b);return response([b]);}
    assert.equal(p.searchParams.get('user_id'),'eq.'+ids[i]);
    const kind=p.searchParams.get('kind').slice(3);
    if(o.method==='PATCH'){const row=rows.find(r=>r.user_id===ids[i]&&r.kind===kind&&r.payload.revision===p.searchParams.get('payload->>revision')?.slice(3));if(!row)return response([]);Object.assign(row,b);return response([row]);}
    if(o.method==='DELETE'){rows=rows.filter(r=>r.user_id!==ids[i]||r.kind!==kind);return response(null,204);}
    return response(rows.filter(r=>r.user_id===ids[i]&&r.kind===kind));
  }
  throw Error('Unexpected endpoint');
 };
 const libraryCalls=[],trackId='a'.repeat(64);
 const library={enabled:true,handle:async(req,res,url,reply)=>{libraryCalls.push({method:req.method,path:url.pathname,query:url.search});return reply(res,200,url.pathname.endsWith('/tracks')?[{id:trackId,name:'Shared track.mp3'}]:{ok:true});}};
 const gateway=createAccountGateway(env,fake,()=>now,library);
 assert.equal(gateway.enabled,true);
 assert.equal(createAccountGateway({...env,WOODSTOCK_ACCOUNT_PUBLIC_KEY:'sb_secret_do_not_use'},fake).enabled,false);
 assert.equal(createAccountGateway({...env,WOODSTOCK_MEMORY_STORE_KEY:''},fake).enabled,false);
 let sequence=0;
 async function call(action,method='GET',data,session='',slot,requestOrigin=origin,activeGateway=gateway){
   const req=Readable.from(data===undefined?[]:[Buffer.from(JSON.stringify(data))]);
   req.method=method;req.headers={origin:requestOrigin,'content-type':'application/json',cookie:session,...(slot===undefined?{}:{'x-woodstock-slot':String(slot)})};req.socket={remoteAddress:'test-'+(++sequence)};
   let status,headers={},output;const res={setHeader(k,v){headers[k]=v},writeHead(s,h){status=s;Object.assign(headers,h)},end(v){output=JSON.parse(v)}};
   await activeGateway.handle(req,res,new URL('/api/woodstock-account/'+action,origin));
   const setCookies=headers['Set-Cookie']===undefined?[]:[].concat(headers['Set-Cookie']);
   const cookie=setCookies.find(value=>value.startsWith('woodstock_account='))?.split(';')[0];
   return {status,headers,output,cookie,setCookies};
 }
 profiles[0].avatar_jpeg='data:image/jpeg;base64,YQ==';
 const selector=(await call('status')).output;
 assert.deepEqual(selector,{enabled:true,profiles:[{slot:1,displayName:'User 1',avatar:'data:image/jpeg;base64,YQ=='},{slot:2,displayName:'User 2',avatar:null}]});
 profiles[0].avatar_jpeg=null;
 assert.equal(calls.length,2);assert(calls.every(c=>c.path==='/rest/v1/woodstock_account_directory'));calls.length=0;
 assert.equal((await call('me')).status,401);
 assert.equal((await call('login','POST',{slot:1,password:passwords[0]},'',undefined,'https://evil.test')).status,403);
 assert.equal(calls.length,0);
 assert.equal((await call('login','POST',{slot:1,password:passwords[1]})).status,401);
 const a=await call('login','POST',{slot:1,password:passwords[0]});
 assert.equal(a.status,200);assert.equal(a.setCookies.length,2);
 assert.ok(a.setCookies.some(value=>value.startsWith('woodstock_account=')));
 assert.ok(a.setCookies.some(value=>value.startsWith('woodstock_remember=')));
 for(const value of a.setCookies)assert.match(value,/HttpOnly; Secure; SameSite=Strict/);
 assert(!JSON.stringify(a.output).includes('mock-token'));assert.equal(a.output.profile.slot,1);
 const b=await call('login','POST',{slot:2,password:passwords[1]});assert.equal(b.status,200);
 assert.notEqual(a.cookie,b.cookie);
 assert.equal((await call('gemini/models','GET',undefined,'',1)).status,401);
 assert.equal((await call('gemini/models','GET',undefined,a.cookie,2)).status,409);
 assert.equal((await call('gemini-credential','POST',{remember:true,key:mockGeminiKey},a.cookie,1)).status,200);
 assert.deepEqual((await call('gemini-credential','GET',undefined,a.cookie,1)).output,{remembered:true});
 assert.deepEqual((await call('gemini-credential','GET',undefined,b.cookie,2)).output,{remembered:false});
 assert.equal((await call('gemini/models','GET',undefined,b.cookie,2)).status,400);
 assert.equal((await call('gemini/models','GET',undefined,a.cookie,1)).output.models[0].name,'models/gemini-test');
 const geminiRequest={model:'gemini-test',request:{contents:[{parts:[{text:'test'}]}]}};
 assert.equal((await call('gemini/generate','POST',geminiRequest,a.cookie,1,'https://evil.test')).status,403);
 assert.equal((await call('gemini/generate','POST',{...geminiRequest,model:'../other'},a.cookie,1)).status,400);
 const generated=await call('gemini/generate','POST',geminiRequest,a.cookie,1);
 assert.equal(generated.status,200);assert.equal(generated.output.candidates[0].content.parts[0].text,'OK');
 assert.equal(JSON.stringify(generated.output).includes(mockGeminiKey),false);assert.equal(geminiCalls,2);
 assert.equal((await call('gemini-credential','POST',{remember:false},a.cookie,1)).status,200);
 const sharedGateway=createAccountGateway({...env,WOODSTOCK_GEMINI_API_KEY:'  '+mockGeminiKey+'\n'},fake,()=>now,library);
 const sharedCall=(action,method,data,session,slot)=>call(action,method,data,session,slot,origin,sharedGateway);
 for(const slot of [1,2]){
   const login=await sharedCall('login','POST',{slot,password:passwords[slot-1]},'',slot);assert.equal(login.status,200);
   assert.deepEqual((await sharedCall('gemini-credential','GET',undefined,login.cookie,slot)).output,{remembered:true,shared:true});
   assert.equal((await sharedCall('gemini-credential','POST',{remember:false},login.cookie,slot)).status,403);
   assert.equal((await sharedCall('gemini/generate','POST',geminiRequest,login.cookie,slot)).status,200);
   assert.equal((await sharedCall('gemini/generate','POST',geminiRequest,login.cookie,3-slot)).status,409);
 }
 assert.equal((await sharedCall('gemini/models','GET',undefined,'',1)).status,401);
 assert.equal(geminiCalls,4);
 const legacyGeminiKey='synthetic_legacy_key_only_for_test';
 assert.equal((await call('gemini-credential','POST',{remember:true,key:legacyGeminiKey},a.cookie,1)).status,200);
 assert.deepEqual((await call('gemini-credential','GET',undefined,a.cookie,1)).output,{remembered:true});
 assert.equal((await call('gemini-credential','POST',{remember:false},a.cookie,1)).status,200);
 const badGateway=createAccountGateway({...env,WOODSTOCK_GEMINI_API_KEY:'invalid'},fake,()=>now,library);
 const badLogin=await call('login','POST',{slot:1,password:passwords[0]},'',1,origin,badGateway);
 assert.equal(badLogin.status,200);
 assert.deepEqual((await call('gemini-credential','GET',undefined,badLogin.cookie,1,origin,badGateway)).output,{remembered:false,shared:true,configurationError:true});
 assert.equal((await call('gemini/models','GET',undefined,badLogin.cookie,1,origin,badGateway)).status,503);
 assert.equal((await call('collection')).status,401);
 assert.equal((await call('collection','GET',undefined,a.cookie,2)).status,409);
 const getCollection=async(cookie,slot)=>(await call('collection','GET',undefined,cookie,slot)).output.collection;
 const change=async(cookie,slot,revision,operation)=>call('collection','POST',{revision,operation},cookie,slot);
 let ca=await getCollection(a.cookie,1),cb=await getCollection(b.cookie,2);
 assert.deepEqual(ca,{revision:null,favorites:[],playlists:[]});
 assert.deepEqual(cb,ca);
 const first=await change(a.cookie,1,null,{type:'favorite',trackId,value:true});
 assert.equal(first.status,200);ca=first.output.collection;assert.deepEqual(ca.favorites,[trackId]);
 assert.equal((await change(a.cookie,1,null,{type:'create',name:'Stale'})).status,409);
 assert.deepEqual(await getCollection(b.cookie,2),cb);
 assert.equal((await change(b.cookie,2,null,{type:'favorite',trackId:'not-a-track',value:true})).status,400);
 ca=(await change(a.cookie,1,ca.revision,{type:'create',name:'David list'})).output.collection;
 const listId=ca.playlists[0].id;
 ca=(await change(a.cookie,1,ca.revision,{type:'add',listId,trackId})).output.collection;
 assert.deepEqual(ca.playlists[0].ids,[trackId]);
 assert.equal((await change(b.cookie,2,null,{type:'delete',listId})).status,400);
 cb=(await change(b.cookie,2,null,{type:'create',name:'Solange list'})).output.collection;
 assert.notEqual(cb.playlists[0].id,listId);
 ca=(await change(a.cookie,1,ca.revision,{type:'rename',listId,name:'Renamed'})).output.collection;
 assert.equal(ca.playlists[0].name,'Renamed');
 ca=(await change(a.cookie,1,ca.revision,{type:'remove',listId,trackId})).output.collection;
 assert.equal(ca.playlists[0].ids.length,0);
 ca=(await change(a.cookie,1,ca.revision,{type:'delete',listId})).output.collection;
 assert.equal(ca.playlists.length,0);assert.deepEqual(ca.favorites,[trackId]);
 assert.equal((await getCollection(b.cookie,2)).playlists[0].name,'Solange list');
 const snapshot=[{id:'44444444-4444-4444-8444-444444444444',name:'Atomic list',ids:[trackId]}];
 const replaced=await change(a.cookie,1,ca.revision,{type:'replace-playlists',playlists:snapshot});
 assert.equal(replaced.status,200);ca=replaced.output.collection;
 assert.deepEqual(ca.playlists,snapshot);assert.deepEqual(ca.favorites,[trackId]);
 assert.equal((await change(a.cookie,1,ca.revision,{type:'replace-playlists',playlists:[...snapshot,...snapshot]})).status,400);
 assert.equal((await change(a.cookie,1,null,{type:'replace-playlists',playlists:[]})).status,409);
 assert.deepEqual((await getCollection(a.cookie,1)).playlists,snapshot);
 assert.equal((await getCollection(b.cookie,2)).playlists[0].name,'Solange list');
 assert.equal((await call('memory?kind=personal_playlists','DELETE',{},a.cookie,1)).status,404);
 const history=async(cookie,slot)=>(await call('history','GET',undefined,cookie,slot)).output.history;
 const historyChange=async(cookie,slot,revision,operation)=>call('history','POST',{revision,operation},cookie,slot);
 let ha=await history(a.cookie,1),hb=await history(b.cookie,2);
 assert.deepEqual(ha,{revision:null,enabled:true,events:[]});assert.deepEqual(hb,ha);
 const event={type:'play',id:'33333333-3333-4333-8333-333333333333',trackId,name:'Song A'};
 ha=(await historyChange(a.cookie,1,null,event)).output.history;
 assert.equal(ha.events.length,1);assert.equal(ha.events[0].name,'Song A');
 assert.deepEqual(await history(b.cookie,2),hb);
 assert.equal((await historyChange(a.cookie,1,null,event)).output.history.events.length,1);
 assert.equal((await historyChange(a.cookie,1,null,{type:'clear'})).status,409);
 const outcome={type:'outcome',id:event.id,outcome:'finished'};
 assert.equal((await historyChange(a.cookie,1,ha.revision,{...outcome,outcome:'invalid'})).status,400);
 assert.equal((await historyChange(b.cookie,2,hb.revision,outcome)).output.history.events.length,0);
 ha=(await historyChange(a.cookie,1,ha.revision,outcome)).output.history;
 assert.equal(ha.events[0].outcome,'finished');
 assert.deepEqual((await historyChange(a.cookie,1,null,outcome)).output.history,ha);
 assert.deepEqual((await historyChange(a.cookie,1,ha.revision,{...outcome,outcome:'skipped'})).output.history,ha);
 const event2={...event,id:'44444444-4444-4444-8444-444444444444'};
 ha=(await historyChange(a.cookie,1,ha.revision,event2)).output.history;
 ha=(await historyChange(a.cookie,1,ha.revision,{type:'outcome',id:event2.id,outcome:'skipped'})).output.history;
 assert.deepEqual((await history(a.cookie,1)).events.map(e=>e.outcome),['skipped','finished']);
 assert.deepEqual((await history(b.cookie,2)).events,[]);
 hb=(await historyChange(b.cookie,2,null,{type:'enable',value:false})).output.history;
 assert.equal((await historyChange(b.cookie,2,hb.revision,event)).output.history.events.length,0);
 assert.equal((await call('history','GET',undefined,b.cookie,1)).status,409);
 ha=(await historyChange(a.cookie,1,ha.revision,{type:'clear'})).output.history;
 assert.equal(ha.events.length,0);assert.equal((await history(b.cookie,2)).enabled,false);
 const legacyKey='file:Old song.mp3|100',legacy={tracks:{[legacyKey]:{title:'Old song',artist:'Artist',genre:'Rock',plays:12,finished:9,skipped:2,last:now-1000}},recent:[{key:legacyKey,title:'Old song',artist:'Artist',genre:'Rock',at:now-1000}]};
 const imported=rows.find(r=>r.user_id===ids[0]&&r.kind==='music');imported.payload.legacy=legacy;
 assert.deepEqual((await history(a.cookie,1)).legacy,legacy);
 assert.equal((await history(b.cookie,2)).legacy,undefined);
 ha=(await historyChange(a.cookie,1,ha.revision,{...event,id:'55555555-5555-4555-8555-555555555555'})).output.history;
 assert.deepEqual(ha.legacy,legacy);assert.equal(ha.events.length,1);
 ha=(await historyChange(a.cookie,1,ha.revision,{type:'clear'})).output.history;
 assert.equal(ha.legacy,undefined);assert.equal(ha.events.length,0);
 const savedFlag=process.env.WOODSTOCK_PRIVATE_ONLY;
 try{
   process.env.WOODSTOCK_PRIVATE_ONLY='true';
   const handleSonora=require('../server/sonora-store');
   for(const pathname of ['/api/sonora/memory','/api/sonora/r2/connect'])for(const method of ['GET','POST','DELETE']){
     let status;const req={method,headers:{}},res={writeHead(s){status=s;},end(){}};
     await handleSonora(req,res,new URL(pathname,origin));assert.equal(status,410);
   }
 }finally{if(savedFlag===undefined)delete process.env.WOODSTOCK_PRIVATE_ONLY;else process.env.WOODSTOCK_PRIVATE_ONLY=savedFlag;}
 assert.equal((await call('memory?kind=music','DELETE',{},a.cookie,1)).status,404);
 const taste=async(cookie,slot)=>(await call('preferences','GET',undefined,cookie,slot)).output.preferences;
 const changeTaste=async(cookie,slot,revision,operation)=>call('preferences','POST',{revision,operation},cookie,slot);
 assert.deepEqual(await taste(a.cookie,1),{revision:null,terms:[]});
 const t=(await changeTaste(a.cookie,1,null,{type:'add',term:'Jazz'})).output.preferences;
 assert.deepEqual(t.terms,['Jazz']);
 assert.deepEqual((await taste(b.cookie,2)).terms,[]);
 assert.equal((await changeTaste(a.cookie,1,null,{type:'add',term:'Rock'})).status,409);
 assert.equal((await changeTaste(b.cookie,2,null,{type:'add',term:'  '})).status,400);
 assert.equal((await call('preferences','GET',undefined,b.cookie,1)).status,409);
 const changedTaste=await changeTaste(a.cookie,1,t.revision,{type:'replace',term:'Jazz',next:'Me gusta el rock'});
 assert.equal(changedTaste.status,200);
 assert.deepEqual(changedTaste.output.preferences.terms,['Me gusta el rock']);
 assert.equal((await changeTaste(a.cookie,1,t.revision,{type:'replace',term:'Jazz',next:'Pop'})).status,409);
 assert.equal((await changeTaste(a.cookie,1,changedTaste.output.preferences.revision,{type:'replace',term:'Me gusta el rock',next:'x'.repeat(81)})).status,400);
 assert.deepEqual((await taste(b.cookie,2)).terms,[]);
 assert.deepEqual((await changeTaste(a.cookie,1,changedTaste.output.preferences.revision,{type:'remove',term:'me gusta el rock'})).output.preferences.terms,[]);
 assert.equal((await call('memory?kind=preferences','DELETE',{},a.cookie,1)).status,404);
 assert.equal((await call('library/tracks')).status,401);
 assert.equal((await call('library/tracks','GET',undefined,a.cookie,2)).status,409);
 assert.equal((await call('library/tracks','GET',undefined,a.cookie,1)).output[0].id,trackId);
 assert.equal((await call('library/tracks','GET',undefined,b.cookie,2)).output[0].id,trackId);
 assert.equal((await call('library/stream/'+trackId+'?slot=1','GET',undefined,a.cookie)).status,200);
 assert.equal((await call('library/stream/'+trackId+'?slot=1','HEAD',undefined,b.cookie)).status,409);
 assert.equal((await call('library/stream/'+trackId+'?slot=2','HEAD',undefined,b.cookie)).status,200);
 assert.equal((await call('library/tracks/'+trackId+'/metadata')).status,401);
 assert.equal((await call('library/tracks/'+trackId+'/metadata','GET',undefined,a.cookie,2)).status,409);
 assert.equal((await call('library/tracks/'+trackId+'/metadata','GET',undefined,b.cookie,2)).status,200);
 for(const [route,method] of [['library/connect','GET'],['library/memory','GET'],['library/tracks','POST'],['library/tracks/invalid','DELETE'],['library/tracks/invalid/metadata','PUT']]){
   assert.equal((await call(route,method,method==='GET'?undefined:{},a.cookie,1)).status,404);
 }
 for(const [route,method] of [['library/tracks/'+trackId,'DELETE'],['library/tracks/'+trackId+'/metadata','PUT']]){
   assert.equal((await call(route,method,{},'',1)).status,401);
   assert.equal((await call(route,method,{},a.cookie,2)).status,409);
   assert.equal((await call(route,method,{},a.cookie,1)).status,200);
 }
 assert.deepEqual(libraryCalls.map(x=>x.path),['/api/sonora/r2/tracks','/api/sonora/r2/tracks','/api/sonora/r2/stream/'+trackId,'/api/sonora/r2/stream/'+trackId,'/api/sonora/r2/tracks/'+trackId+'/metadata','/api/sonora/r2/tracks/'+trackId,'/api/sonora/r2/tracks/'+trackId+'/metadata']);
 assert(libraryCalls.every(x=>x.query===''));
 assert.equal((await call('profile','POST',{displayName:'Invalid cross-tab',avatar:null},b.cookie,1)).status,409);
 assert.equal((await call('profile','POST',{displayName:'My profile',avatar:null,user_id:ids[1]},a.cookie,1)).output.profile.displayName,'My profile');
 const initial=await call('conversation','GET',undefined,a.cookie,1);
 assert.deepEqual(initial.output.conversation,{revision:null,enabled:false,notes:[]});
 const denied=await call('conversation','POST',{revision:null,operation:{type:'note',text:'Example note'}},a.cookie,1);
 assert.equal(denied.status,403);
 const enabled=await call('conversation','POST',{revision:null,operation:{type:'enable',value:true}},a.cookie,1);
 assert.equal(enabled.status,200);
 const note=await call('conversation','POST',{revision:enabled.output.conversation.revision,operation:{type:'note',text:'Example note'}},a.cookie,1);
 assert.equal(note.status,200);
 assert.equal(note.output.conversation.notes.length,1);
 assert.deepEqual((await call('conversation','GET',undefined,b.cookie,2)).output.conversation.notes,[]);
 const cleared=await call('conversation','POST',{revision:note.output.conversation.revision,operation:{type:'clear'}},a.cookie,1);
 assert.equal(cleared.status,200);
 assert.equal(cleared.output.conversation.notes.length,0);
 assert.equal((await call('recover','POST',{slot:1,email:emails[1]})).status,200);
 assert.equal(calls.at(-1).body.email,emails[0]);
 assert.equal((await call('reset','POST',{slot:1,code:'000000',password:'NewPassword123'})).status,401);
 assert.equal((await call('reset','POST',{slot:1,code:'123456',password:'short'})).status,400);
 assert.equal((await call('reset','POST',{slot:1,code:'123456',password:'NewPassword123'})).status,200);
 assert.equal((await call('me','GET',undefined,a.cookie)).status,401);
 assert.equal((await call('me','GET',undefined,b.cookie)).status,200);
 assert.equal((await call('login','POST',{slot:1,password:'FirstPassword123'})).status,401);
 const newA=await call('login','POST',{slot:1,password:'NewPassword123'});assert.equal(newA.status,200);
 assert.equal((await call('logout','POST',{},newA.cookie,2)).status,409);
 assert.equal((await call('logout','POST',{},newA.cookie,1)).status,200);
 assert.equal((await call('me','GET',undefined,newA.cookie)).status,401);
 const edit=await call('login','POST',{slot:1,password:'NewPassword123'});
 assert.equal(edit.status,200);
 assert.equal((await call('email-change','POST',{currentPassword:'wrong',email:'changed@example.invalid'},edit.cookie,1)).status,401);
 assert.equal((await call('email-change','POST',{currentPassword:'NewPassword123',email:emails[1]},edit.cookie,1)).status,400);
 assert.equal((await call('email-change','POST',{currentPassword:'NewPassword123',email:'changed@example.invalid'},edit.cookie,1)).status,200);
 assert.equal((await call('email-verify','POST',{which:'old',code:'123456'},edit.cookie,1)).output.complete,false);
 assert.equal(emails[0],'one@example.invalid');
 assert.equal((await call('email-verify','POST',{which:'new',code:'123456'},edit.cookie,1)).output.complete,true);
 assert.equal((await call('me','GET',undefined,edit.cookie)).status,401);
 const afterEmail=await call('login','POST',{slot:1,password:'NewPassword123'});
 assert.equal(afterEmail.output.email,'changed@example.invalid');
 assert.equal((await call('password-change','POST',{currentPassword:'NewPassword123',password:'AnotherPassword123'},afterEmail.cookie,1)).status,200);
 assert.equal((await call('me','GET',undefined,afterEmail.cookie)).status,401);
 assert.equal((await call('login','POST',{slot:1,password:'AnotherPassword123'})).status,200);
 assert.equal((await call('me','GET',undefined,b.cookie)).status,200);
 now+=3600001;assert.equal((await call('me','GET',undefined,b.cookie)).status,401);
 console.log('Woodstock account gateway: mocked provider, two independent sessions, origin guard, cross-tab rejection, recovery, own data, authenticated shared library and expiry passed');
}
if(require.main===module)testAccounts().catch(e=>{console.error(e);process.exitCode=1;});
module.exports=testAccounts;

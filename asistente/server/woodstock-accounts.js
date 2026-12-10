'use strict';
// Private account gateway. No admin/service key, no tokens or passwords in browser storage.
// Feature stays disabled until two account emails, an HTTPS origin and a public Auth key are configured.
const crypto=require('node:crypto');
const security=require('./security');
const trackIdOk=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const listIdOk=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
function cleanCollection(value){
  if(!value||typeof value!=='object'||!listIdOk(value.revision)||!Array.isArray(value.favorites)||!Array.isArray(value.playlists)||value.favorites.length>1000||value.playlists.length>30)return null;
  if(value.favorites.some(id=>!trackIdOk(id))||new Set(value.favorites).size!==value.favorites.length)return null;
  const seen=new Set();
  for(const p of value.playlists){
    if(!p||!listIdOk(p.id)||seen.has(p.id)||typeof p.name!=='string'||p.name!==p.name.trim()||!p.name||p.name.length>60||/[\u0000-\u001f\u007f]/.test(p.name)||!Array.isArray(p.ids)||p.ids.length>300||p.ids.some(id=>!trackIdOk(id))||new Set(p.ids).size!==p.ids.length)return null;
    seen.add(p.id);
  }
  return {revision:value.revision,favorites:[...value.favorites],playlists:value.playlists.map(p=>({id:p.id,name:p.name,ids:[...p.ids]}))};
}
function collectionChange(state,op,newId){
  const bad=message=>{throw Object.assign(new Error(message),{status:400});};
  if(!op||typeof op!=='object')bad('Operación no válida.');
  const name=typeof op.name==='string'?op.name.trim():'';
  const validName=()=>name&&name.length<=60&&!/[\u0000-\u001f\u007f]/.test(name);
  if(op.type==='replace-playlists'){
    // Replace only the authenticated account's playlists, never its favorites.
    // The caller's revision is checked before this operation and by the database CAS.
    const next=cleanCollection({revision:state.revision||newId(),favorites:state.favorites,playlists:op.playlists});
    if(!next)bad('Listas no válidas o límite alcanzado.');
    state.playlists=next.playlists;
  }else if(op.type==='favorite'){
    if(!trackIdOk(op.trackId)||typeof op.value!=='boolean')bad('Favorita no válida.');
    state.favorites=state.favorites.filter(id=>id!==op.trackId);
    if(op.value){if(state.favorites.length>=1000)bad('Límite de favoritas alcanzado.');state.favorites.push(op.trackId);}
  }else if(op.type==='create'){
    if(!validName()||state.playlists.length>=30)bad('Nombre o límite de listas no válido.');
    state.playlists.push({id:newId(),name,ids:[]});
  }else{
    const p=state.playlists.find(p=>p.id===op.listId);
    if(!p)bad('Lista no disponible.');
    if(op.type==='rename'){if(!validName())bad('Nombre no válido.');p.name=name;}
    else if(op.type==='delete')state.playlists=state.playlists.filter(x=>x!==p);
    else if(op.type==='add'||op.type==='remove'){
      if(!trackIdOk(op.trackId))bad('Canción no válida.');
      if(op.type==='remove')p.ids=p.ids.filter(id=>id!==op.trackId);
      else if(!p.ids.includes(op.trackId)){if(p.ids.length>=300)bad('Límite de canciones alcanzado.');p.ids.push(op.trackId);}
    }else bad('Operación no válida.');
  }
  return state;
}
function validLegacyHistory(value){
  if(value===undefined)return true;
  const validText=v=>typeof v==='string'&&v.length<=180;
  const validKey=v=>typeof v==='string'&&v.startsWith('file:')&&v.length<=220;
  const count=v=>Number.isSafeInteger(v)&&v>=0;
  if(!value||typeof value!=='object'||!value.tracks||typeof value.tracks!=='object'||Array.isArray(value.tracks)||!Array.isArray(value.recent)||Object.keys(value.tracks).length>350||value.recent.length>60)return false;
  return Object.entries(value.tracks).every(([key,r])=>validKey(key)&&r&&validText(r.title)&&validText(r.artist)&&validText(r.genre)&&[r.plays,r.finished,r.skipped,r.last].every(count))&&value.recent.every(r=>r&&validKey(r.key)&&validText(r.title)&&validText(r.artist)&&validText(r.genre)&&count(r.at));
}
function cleanPlayback(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const out={};const bool=['sonora-ai-enabled','woodstock-dj-gemini','woodstock-identify-ai','woodstock-lyrics-ai-auto','sonora-shuffle','sonora-skipsilence','sonora-accent','sonora-replies','woodstock-aurora-ui','woodstock-studio-normalize','woodstock-studio-adaptive','woodstock-studio-space','woodstock-studio-protect','woodstock-studio-overlap','woodstock-studio-smartmix','woodstock-studio-preload','woodstock-studio-gapless','woodstock-studio-analysis','woodstock-mic-duck','woodstock-mic-isolation'];
  const ranges={'sonora-volume':[0,1],'sonora-rate':[.5,2],'sonora-crossfade':[0,15],'sonora-voice-rate':[.5,2],'sonora-last-volume':[0,1]};
  for(const [k,x] of Object.entries(v)){
    if(k==='queue'){if(!Array.isArray(x)||x.length>500||x.some(id=>!trackIdOk(id)))return null;out[k]=x.slice();}
    else if(k==='resume'){if(x===null){out[k]=null;continue;}if(!x||!trackIdOk(x.id)||!Number.isFinite(x.position)||x.position<0||x.position>3600)return null;out[k]={id:x.id,position:x.position};}
    else if(/^lyric:[a-f0-9]{64}$/.test(k)){
      if(!x||typeof x.signature!=='string'||!/^[a-f0-9]{1,8}:\d{1,6}$/.test(x.signature)||!Number.isFinite(x.delay)||Math.abs(x.delay)>30)return null;
      const times=x.times;if(times!==null&&(!Array.isArray(times)||!times.length||times.length>180||!times.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=3600&&(i===0||v>=times[i-1]))))return null;
      out[k]={signature:x.signature,delay:Math.round(x.delay*10)/10,times:times===null?null:times.slice()};
    }
    else if(k==='woodstock-mic-language'&&['es-PE','es-MX','es-ES','es-US','en-US'].includes(x))out[k]=x;
    else if(k==='woodstock-smart-mix-style'&&['short','balanced','long'].includes(x))out[k]=x;
    else if(k==='woodstock-mic-review'&&['smart','always'].includes(x))out[k]=x;
    else if(bool.includes(k)&&['true','false'].includes(x))out[k]=x;
    else if(Object.hasOwn(ranges,k)&&typeof x==='string'&&x.trim()!==''&&Number.isFinite(Number(x))&&Number(x)>=ranges[k][0]&&Number(x)<=ranges[k][1])out[k]=x;
    else if(k==='sonora-ai-model'&&typeof x==='string'&&/^gemini-[A-Za-z0-9._-]{1,93}$/.test(x))out[k]=x;
    else if(k==='sonora-repeat'&&['off','all','one'].includes(x))out[k]=x;
    else if(k==='sonora-eq'&&typeof x==='string'){let a;try{a=JSON.parse(x)}catch{return null}if(!Array.isArray(a)||a.length!==5||a.some(n=>!Number.isFinite(n)||Math.abs(n)>15))return null;out[k]=JSON.stringify(a);}
    else return null;
  }return out;
}
function validGeminiKey(x){return typeof x==='string'&&/^(?:[A-Za-z0-9_-]{20,256}|AQ\.[A-Za-z0-9_-]{16,1020})$/.test(x);}
function geminiCipherKey(secret){return crypto.createHash('sha256').update('woodstock-gemini-credential-v1\0'+secret).digest();}
function sealGeminiKey(value,userId,secret){
  if(!validGeminiKey(value))throw Error('Invalid credential');
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',geminiCipherKey(secret),iv);
  cipher.setAAD(Buffer.from('gemini:'+userId));
  const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return {version:1,encrypted:Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url')};
}
function openGeminiKey(payload,userId,secret){
  if(payload?.version!==1||typeof payload.encrypted!=='string'||payload.encrypted.length>1408||!/^[A-Za-z0-9_-]+$/.test(payload.encrypted))throw Error('Invalid credential');
  const bytes=Buffer.from(payload.encrypted,'base64url');if(bytes.length<48)throw Error('Invalid credential');
  const cipher=crypto.createDecipheriv('aes-256-gcm',geminiCipherKey(secret),bytes.subarray(0,12));cipher.setAAD(Buffer.from('gemini:'+userId));cipher.setAuthTag(bytes.subarray(12,28));
  const value=Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');if(!validGeminiKey(value))throw Error('Invalid credential');return value;
}
function createAccountGateway(env=process.env,fetcher=fetch,clock=Date.now,library=null){
  const base=env.WOODSTOCK_ACCOUNT_URL||env.WOODSTOCK_MEMORY_URL||'',key=env.WOODSTOCK_ACCOUNT_PUBLIC_KEY||'';
  const directoryKey=env.WOODSTOCK_MEMORY_STORE_KEY||'';
  const origin=env.WOODSTOCK_ACCOUNT_ORIGIN||'';
  const sharedGeminiConfigured=Object.hasOwn(env,'WOODSTOCK_GEMINI_API_KEY');
  const configuredGeminiKey=String(env.WOODSTOCK_GEMINI_API_KEY||'').trim();
  const sharedGeminiKey=validGeminiKey(configuredGeminiKey)?configuredGeminiKey:'';
  let publicKey=key.startsWith('sb_publishable_');
  if(!publicKey&&key.split('.').length===3){try{publicKey=JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon';}catch{}}
  const enabled=/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base)&&publicKey&&key.length>24&&/^https:\/\/[^/?#]+$/.test(origin)&&directoryKey.length===64;
  const sessions=new Map(),refreshing=new Map(),cookie='woodstock_account',rememberCookie='woodstock_remember',path='/api/woodstock-account',rememberSeconds=30*86400;
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
  const cookieValue=(name,value,seconds)=>name+'='+value+'; Path='+path+'; HttpOnly; Secure; SameSite=Strict'+(seconds===null?'':'; Max-Age='+seconds);
  const readCookie=(req,name)=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
  function readId(req){const v=readCookie(req,cookie);return /^[0-9a-f]{64}$/.test(v)?v:'';}
  function session(req){const id=readId(req),s=sessions.get(id);if(s&&s.until>clock()&&s.accessUntil>clock()+15000)return s;return null;}
  function rememberKey(){return crypto.createHash('sha256').update('woodstock-remember-v1\0'+directoryKey).digest();}
  function sealRemember(id,s){
    const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',rememberKey(),iv);
    cipher.setAAD(Buffer.from(cookie+':'+id));
    const bytes=Buffer.concat([cipher.update(JSON.stringify({refresh:s.refresh,userId:s.userId,slot:s.slot,until:s.until}),'utf8'),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64url');
  }
  function openRemember(req,id){
    const value=readCookie(req,rememberCookie);if(!id||!value||value.length>3500||!/^[A-Za-z0-9_-]+$/.test(value))return null;
    try{const bytes=Buffer.from(value,'base64url');if(bytes.length<29)return null;
      const decipher=crypto.createDecipheriv('aes-256-gcm',rememberKey(),bytes.subarray(0,12));decipher.setAAD(Buffer.from(cookie+':'+id));decipher.setAuthTag(bytes.subarray(12,28));
      const p=JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'));
      if(!p||typeof p.refresh!=='string'||p.refresh.length<8||p.refresh.length>1800||!listIdOk(p.userId)||!slotOf(p.slot)||!Number.isFinite(p.until)||p.until<=clock()||p.until>clock()+rememberSeconds*1000)return null;
      return p;
    }catch{return null;}
  }
  function setSessionCookies(res,id,s){
    if(s?.refresh){const seconds=Math.max(0,Math.floor((s.until-clock())/1000));res.setHeader('Set-Cookie',[cookieValue(cookie,id,seconds),cookieValue(rememberCookie,sealRemember(id,s),seconds)]);}
    else res.setHeader('Set-Cookie',[cookieValue(cookie,id,s?null:0),cookieValue(rememberCookie,'',0)]);
  }
  function drop(req,res){sessions.delete(readId(req));setSessionCookies(res,'',null);}
  async function restoreSession(req,res){
    const id=readId(req);if(!id)return null;
    const current=session(req);if(current)return current;
    const cached=sessions.get(id),remembered=cached?.refresh&&cached.until>clock()?cached:openRemember(req,id);
    if(!remembered){sessions.delete(id);return null;}
    let task=refreshing.get(id);
    if(!task){
      if(refreshing.size>=100)throw fail(429,'Demasiadas sesiones en renovación.');
      task=(async()=>{
        const auth=await request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:remembered.refresh});
        const row=await identity(auth.access_token,remembered.slot);
        if(row.user_id!==remembered.userId||typeof auth.refresh_token!=='string'||!auth.refresh_token||!Number.isFinite(auth.expires_in)||auth.expires_in<=0)throw fail(401,'Sesión no válida.');
        const next={token:auth.access_token,refresh:auth.refresh_token,userId:row.user_id,slot:row.slot,until:remembered.until,accessUntil:clock()+Math.min(auth.expires_in,3600)*1000};
        sessions.set(id,next);return next;
      })().finally(()=>refreshing.delete(id));refreshing.set(id,task);
    }
    try{const next=await task;setSessionCookies(res,id,next);return next;}
    catch(e){if([401,403].includes(e.status)){drop(req,res);return null;}throw e;}
  }
  function passwordOk(v){return typeof v==='string'&&v.length>=12&&v.length<=128;}
  function slotOf(v){return v===1||v===2?v:0;}
  async function request(endpoint,method='GET',body,token,prefer){
    const r=await fetcher(base+endpoint,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(prefer?{Prefer:prefer}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    if(!r.ok)throw fail(r.status===409?409:r.status===429?429:r.status>=500?502:401,r.status===429?'Demasiadas solicitudes. Intenta más tarde.':r.status>=500?'Servicio de cuentas no disponible.':'No se pudo verificar la solicitud.');
    const text=await r.text();return text?JSON.parse(text):null;
  }
  async function directory(slot,withAvatar=false){
    const r=await fetcher(base+'/rest/v1/woodstock_account_directory?select=slot,user_id,email,display_name'+(withAvatar?',avatar_jpeg':'')+'&slot=eq.'+slot,{headers:{apikey:key,'x-woodstock-store-key':directoryKey},redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw fail(503,'Directorio no disponible.');
    const rows=JSON.parse(await r.text());const row=Array.isArray(rows)&&rows.length===1?rows[0]:null;
    if(!row||row.slot!==slot||typeof row.email!=='string')throw fail(503,'Perfil no configurado.');
    return row;
  }
  async function identity(token,expectedSlot){
    const user=await request('/auth/v1/user','GET',undefined,token);
    if(!/^[0-9a-f-]{36}$/i.test(user?.id||'')||!user.email_confirmed_at)throw fail(401,'Cuenta no verificada.');
    const rows=await request('/rest/v1/woodstock_accounts?select=user_id,slot,display_name,avatar_jpeg&user_id=eq.'+user.id,'GET',undefined,token);
    const row=Array.isArray(rows)&&rows.length===1?rows[0]:null;
    if(!row||row.user_id!==user.id||!slotOf(row.slot)||(expectedSlot&&row.slot!==expectedSlot))throw fail(403,'Esta cuenta no corresponde al perfil elegido.');
    return {...row,email:String(user.email||'').toLowerCase()};
  }
  function start(req,res,auth,row,remember=false){
    if(typeof auth.access_token!=='string'||!Number.isFinite(auth.expires_in)||auth.expires_in<=0)throw fail(401,'Sesión no válida.');
    if(remember&&(typeof auth.refresh_token!=='string'||auth.refresh_token.length<8||auth.refresh_token.length>1800))throw fail(502,'No se pudo preparar la sesión recordada.');
    drop(req,res);const now=clock();
    for(const [id,s] of sessions)if(s.until<=now)sessions.delete(id);
    if(sessions.size>=500)sessions.delete(sessions.keys().next().value);
    const id=crypto.randomBytes(32).toString('hex'),seconds=Math.floor(Math.min(auth.expires_in,3600));
    const value={token:auth.access_token,userId:row.user_id,slot:row.slot,until:now+(remember?rememberSeconds:seconds)*1000,accessUntil:now+seconds*1000,...(remember?{refresh:auth.refresh_token}:{})};
    sessions.set(id,value);setSessionCookies(res,id,value);
  }
  async function body(req,max=300000){
    let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)throw fail(413,'Solicitud demasiado grande.');chunks.push(chunk);}
    try{const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();return obj;}catch{throw fail(400,'Solicitud no válida.');}
  }
  function profile(row){return {slot:row.slot,displayName:row.display_name,avatar:row.avatar_jpeg||null};}
  async function handle(req,res,url){
    const action=url.pathname.slice(path.length+1);
    if(action==='status'&&req.method==='GET'){
      if(!enabled)return respond(res,200,{enabled:false});
      try{const rows=await Promise.all([directory(1,true),directory(2,true)]);return respond(res,200,{enabled:true,profiles:rows.map(r=>({slot:r.slot,displayName:r.display_name,avatar:typeof r.avatar_jpeg==='string'&&r.avatar_jpeg.length<=180000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(r.avatar_jpeg)?r.avatar_jpeg:null}))});}catch{return respond(res,200,{enabled:false});}
    }
    if(!enabled)return respond(res,503,{error:'Acceso de cuentas aún no configurado.'});
    // Account mutations require exact trusted origin and JSON; only the authenticated audio upload accepts binary.
    const binaryUpload=action==='library/tracks'&&req.method==='POST'&&/^application\/octet-stream(?:;|$)/i.test(req.headers['content-type']||'');
    if(!['GET','HEAD'].includes(req.method)&&(req.headers.origin!==origin||(!binaryUpload&&!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))))return respond(res,403,{error:'Origen no permitido.'});
    try{
      if(action==='login'&&req.method==='POST'){
        const b=await body(req,4096),slot=slotOf(b.slot);
        if(!slot||typeof b.password!=='string'||!b.password||b.password.length>128)throw fail(400,'Datos de acceso no válidos.');
        if(!security.limit('woodstock-login:'+security.ip(req),12,60000)||!security.limit('woodstock-login-slot:'+slot,30,60000))throw fail(429,'Demasiados intentos.');
        const auth=await request('/auth/v1/token?grant_type=password','POST',{email:(await directory(slot)).email,password:b.password});
        const row=await identity(auth.access_token,slot);start(req,res,auth,row,b.remember===true);return respond(res,200,{profile:profile(row),email:row.email});
      }
      if(action==='recover'&&req.method==='POST'){
        const b=await body(req,4096),slot=slotOf(b.slot);
        if(!slot)throw fail(400,'Perfil no válido.');
        if(!security.limit('woodstock-recover:'+security.ip(req),4,600000)||!security.limit('woodstock-recover-slot:'+slot,3,600000))throw fail(429,'Demasiadas solicitudes.');
        await request('/auth/v1/recover','POST',{email:(await directory(slot)).email});return respond(res,200,{ok:true});
      }
      if(action==='reset'&&req.method==='POST'){
        const b=await body(req,4096),slot=slotOf(b.slot);
        if(!slot||!passwordOk(b.password)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))throw fail(400,'Código de seis dígitos y contraseña de 12 a 128 caracteres requeridos.');
        if(!security.limit('woodstock-reset:'+security.ip(req),8,600000)||!security.limit('woodstock-reset-slot:'+slot,10,600000))throw fail(429,'Demasiados intentos.');
        const auth=await request('/auth/v1/verify','POST',{email:(await directory(slot)).email,token:b.code,type:'recovery'});
        const row=await identity(auth.access_token,slot);
        await request('/auth/v1/user','PUT',{password:b.password},auth.access_token);
        for(const [id,s] of sessions)if(s.userId===row.user_id)sessions.delete(id);
        // Revoke refresh sessions after reset, including remembered devices.
        let revoked=true;try{await request('/auth/v1/logout?scope=global','POST',undefined,auth.access_token);}catch{revoked=false;}
        const current=session(req)||openRemember(req,readId(req));if(!current||current.userId===row.user_id)drop(req,res);
        return respond(res,200,{ok:true,sessionsRevoked:revoked});
      }
      if(action==='logout'&&req.method==='POST'){
        const s=await restoreSession(req,res);if(s&&req.headers['x-woodstock-slot']!==String(s.slot))throw fail(409,'El perfil activo cambió en otra pestaña.');drop(req,res);let revoked=true;if(s){try{await request('/auth/v1/logout?scope=local','POST',undefined,s.token);}catch{revoked=false;}}
        return respond(res,200,{ok:true,sessionsRevoked:revoked});
      }
      const s=await restoreSession(req,res);if(!s)throw fail(401,'Inicia sesión.');
      const row=await identity(s.token,s.slot);if(row.user_id!==s.userId)throw fail(403,'Sesión no válida.');
      if(action==='me'&&req.method==='GET')return respond(res,200,{profile:profile(row),email:row.email});
      // Audio uses a native HTML audio element (no custom headers). Bind its URL to the
      // selected slot and validate the authenticated session on every range request.
      if(action.startsWith('library/')){
        const target=action.slice('library/'.length);
        const allowed=(/^(tracks|usage)$/.test(target)||/^tracks\/[a-f0-9]{64}\/metadata$/.test(target))&&req.method==='GET';
        const mutation=(target==='tracks'&&req.method==='POST'&&binaryUpload)||(/^tracks\/[a-f0-9]{64}$/.test(target)&&req.method==='DELETE')||(/^tracks\/[a-f0-9]{64}\/metadata$/.test(target)&&req.method==='PUT');
        const media=/^stream\/([a-f0-9]{64})$/.test(target)&&['GET','HEAD'].includes(req.method);
        if(!allowed&&!media&&!mutation)throw fail(404,'Ruta de biblioteca no disponible.');
        if(media?url.searchParams.get('slot')!==String(row.slot):req.headers['x-woodstock-slot']!==String(row.slot))throw fail(409,'El perfil activo cambió en otra pestaña.');
        if(!library?.enabled)throw fail(503,'Biblioteca compartida no disponible.');
        const upstream=new URL('/api/sonora/r2/'+target,'http://localhost');
        if(mutation){if(!security.limit('woodstock-library-write:'+row.user_id,240,600000))throw fail(429,'Demasiadas operaciones de biblioteca. Intenta más tarde.');if(binaryUpload)upstream.searchParams.set('name',url.searchParams.get('name')||'');}
        return await library.handle(req,res,upstream,respond);
      }
      if(req.headers['x-woodstock-slot']!==String(row.slot))throw fail(409,'El perfil activo cambió en otra pestaña.');
      // Acoustic lookup belongs to the shared music library; no personal memory or credentials are returned.
      if(action==='acoustic/status'&&req.method==='GET'){
        const acoustic=require('./woodstock-acoustic');
        return respond(res,200,{acousticEnabled:Boolean(acoustic.enabled&&acoustic.engineReady()),acousticLinkEnabled:Boolean(acoustic.enabled&&library?.enabled)});
      }
      if(action==='acoustic/link'&&['GET','POST'].includes(req.method)){
        const acoustic=require('./woodstock-acoustic');
        if(!security.limit('woodstock-private-acoustic-link:'+row.user_id,req.method==='POST'?5:30,60000))throw fail(429,'Demasiadas consultas de vinculación.');
        return await acoustic.handleLink(req,res,url,respond);
      }
      if(action==='acoustic/lookup'&&req.method==='POST'){
        const acoustic=require('./woodstock-acoustic');
        if(!security.limit('woodstock-private-acoustic:'+row.user_id,30,60000))throw fail(429,'Demasiadas consultas acústicas.');
        return await acoustic.handle(req,res,url,respond);
      }
      // Re-authenticate the active account before enabling a password-protected offline copy.
      if(action==='offline-verify'&&req.method==='POST'){
        if(!security.limit('woodstock-offline-verify-ip:'+security.ip(req),8,600000)||!security.limit('woodstock-offline-verify-user:'+row.user_id,8,600000))throw fail(429,'Demasiados intentos.');
        const b=await body(req,4096);
        if(typeof b.password!=='string'||!b.password||b.password.length>128)throw fail(400,'Introduce tu contraseña habitual.');
        const auth=await request('/auth/v1/token?grant_type=password','POST',{email:row.email,password:b.password});
        try{const verified=await identity(auth.access_token,row.slot);if(verified.user_id!==row.user_id)throw fail(403,'No se pudo verificar tu identidad.');}
        finally{try{await request('/auth/v1/logout?scope=local','POST',undefined,auth.access_token);}catch{}}
        return respond(res,200,{ok:true});
      }
      if(['password-change','email-change','email-verify'].includes(action)&&req.method==='POST'){
        if(!security.limit('woodstock-security:'+security.ip(req),12,600000)||!security.limit('woodstock-security-user:'+row.user_id,10,600000))throw fail(429,'Demasiadas solicitudes.');
        const b=await body(req,4096);
        if(action==='email-verify'){
          const pending=s.emailChange;
          if(!pending||pending.until<clock()||!['old','new'].includes(b.which)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))throw fail(400,'Cambio pendiente o código no válido.');
          const email=b.which==='old'?pending.old:pending.next;
          if(pending.done.includes(b.which))throw fail(400,'Ese correo ya fue confirmado.');
          await request('/auth/v1/verify','POST',{email,token:b.code,type:'email_change'});
          pending.done.push(b.which);
          const current=await directory(row.slot);
          if(current.user_id===row.user_id&&current.email===pending.next){
            for(const [id,item] of sessions)if(item.userId===row.user_id)sessions.delete(id);
            try{await request('/auth/v1/logout?scope=global','POST',undefined,s.token);}catch{}
            drop(req,res);return respond(res,200,{complete:true});
          }
          return respond(res,200,{complete:false,confirmed:pending.done});
        }
        if(typeof b.currentPassword!=='string'||!b.currentPassword||b.currentPassword.length>128)throw fail(400,'Introduce tu contraseña actual.');
        const auth=await request('/auth/v1/token?grant_type=password','POST',{email:row.email,password:b.currentPassword});
        const verified=await identity(auth.access_token,row.slot);
        if(verified.user_id!==row.user_id)throw fail(403,'No se pudo verificar tu identidad.');
        if(action==='password-change'){
          if(!passwordOk(b.password)||b.password===b.currentPassword)throw fail(400,'Elige una contraseña nueva de 12 a 128 caracteres.');
          await request('/auth/v1/user','PUT',{password:b.password,current_password:b.currentPassword},auth.access_token);
          for(const [id,item] of sessions)if(item.userId===row.user_id)sessions.delete(id);
          let revoked=true;try{await request('/auth/v1/logout?scope=global','POST',undefined,auth.access_token);}catch{revoked=false;}
          drop(req,res);return respond(res,200,{ok:true,sessionsRevoked:revoked});
        }
        const next=typeof b.email==='string'?b.email.trim().toLowerCase():'';
        if(next.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)||next===row.email||next===(await directory(row.slot===1?2:1)).email)throw fail(400,'Elige otro correo electrónico válido.');
        await request('/auth/v1/user','PUT',{email:next},auth.access_token);
        s.emailChange={old:row.email,next,done:[],until:clock()+600000};
        // The directory follows only auth.users.email after provider confirmation.
        return respond(res,200,{ok:true});
      }
      if(action==='profile'&&req.method==='POST'){
        const b=await body(req),name=typeof b.displayName==='string'?b.displayName.trim():'',avatar=b.avatar;
        if(!name||name.length>32||/[\u0000-\u001f\u007f]/.test(name)||!(avatar===null||typeof avatar==='string'&&avatar.length<=180000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)))throw fail(400,'Nombre o foto no válidos.');
        const rows=await request('/rest/v1/woodstock_accounts?user_id=eq.'+row.user_id,'PATCH',{display_name:name,avatar_jpeg:avatar},s.token,'return=representation');
        if(!Array.isArray(rows)||rows.length!==1)throw fail(403,'No se pudo actualizar el perfil.');
        return respond(res,200,{profile:profile(rows[0])});
      }
      // Fixed-origin Gemini transport: credentials are decrypted only on the server.
      if(action==='gemini/models'&&req.method==='GET'||action==='gemini/generate'&&req.method==='POST'){
        if(!security.limit('woodstock-gemini:'+row.user_id,60,60000))return respond(res,429,{error:'Demasiadas consultas de Gemini.',code:'WOODSTOCK_RATE_LIMIT'});
        const generate=action==='gemini/generate';
        const b=generate?await body(req,1048576):null;
        if(generate&&(!b||typeof b.model!=='string'||!/^gemini-[A-Za-z0-9._-]{1,93}$/.test(b.model)||!b.request||typeof b.request!=='object'||Array.isArray(b.request)||!Array.isArray(b.request.contents)))throw fail(400,'Petición de Gemini no válida.');
        if(sharedGeminiConfigured&&!sharedGeminiKey)throw fail(503,'La clave compartida de Gemini no tiene un formato válido en Render.');
        let credential=sharedGeminiKey;
        if(!credential){
          const rows=await request('/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.gemini_credential&select=payload','GET',undefined,s.token);
          if(!Array.isArray(rows)||rows.length!==1)throw fail(400,'No hay una clave de Gemini guardada.');
          try{credential=openGeminiKey(rows[0].payload,row.user_id,directoryKey);}catch{throw fail(400,'No se pudo recuperar la clave de Gemini.');}
        }
        const endpoint='https://generativelanguage.googleapis.com/v1beta/models'+(generate?'/'+encodeURIComponent(b.model)+':generateContent':'?pageSize=1000');
        const disconnect=new AbortController(),timeout=AbortSignal.timeout(45000);
        const onClose=()=>{if(!res.writableEnded)disconnect.abort();};res.once?.('close',onClose);
        try{
          let upstream;try{upstream=await fetcher(endpoint,{method:generate?'POST':'GET',headers:{'x-goog-api-key':credential,...(generate?{'Content-Type':'application/json'}:{})},...(generate?{body:JSON.stringify(b.request)}:{}),redirect:'error',signal:AbortSignal.any([timeout,disconnect.signal])});}catch{if(disconnect.signal.aborted)return;throw fail(timeout.aborted?504:502,'No se pudo conectar con Gemini.');}
          if(!upstream.ok){await upstream.body?.cancel().catch(()=>{});throw fail([400,401,403,404,429,500,502,503,504].includes(upstream.status)?upstream.status:502,'Gemini no pudo completar la solicitud.');}
          let result;try{const raw=await upstream.text();if(Buffer.byteLength(raw)>4194304)throw Error('Response too large');result=JSON.parse(raw.replaceAll(credential,'[clave oculta]'));}catch{if(disconnect.signal.aborted)return;throw fail(timeout.aborted?504:502,'Respuesta de Gemini no válida.');}
          if(!disconnect.signal.aborted)return respond(res,200,result);
        }finally{res.removeListener?.('close',onClose);}
      }
      if(action==='gemini-credential'&&['GET','POST'].includes(req.method)){
        if(sharedGeminiConfigured){if(req.method==='GET')return respond(res,200,{remembered:Boolean(sharedGeminiKey),shared:true,...(!sharedGeminiKey?{configurationError:true}:{})});throw fail(403,'La clave compartida se administra desde el servidor.');}
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.gemini_credential';
        if(req.method==='GET'){
          const rows=await request(query+'&select=payload','GET',undefined,s.token);
          if(!Array.isArray(rows)||rows.length>1)throw fail(502,'Credencial no disponible.');
          if(!rows.length)return respond(res,200,{remembered:false});
          try{openGeminiKey(rows[0].payload,row.user_id,directoryKey);return respond(res,200,{remembered:true});}catch{throw fail(409,'La clave guardada no pudo recuperarse. Vuelve a introducirla.');}
        }
        const b=await body(req,2048);
        if(b.remember===false){await request(query,'DELETE',undefined,s.token);return respond(res,200,{remembered:false});}
        if(b.remember!==true||!validGeminiKey(b.key))throw fail(400,'Introduce una clave de Gemini válida.');
        const record={user_id:row.user_id,kind:'gemini_credential',payload:sealGeminiKey(b.key,row.user_id,directoryKey),updated_at:new Date(clock()).toISOString()};
        const saved=await request('/rest/v1/woodstock_private_memory?on_conflict=user_id,kind','POST',record,s.token,'resolution=merge-duplicates,return=representation');
        if(!Array.isArray(saved)||saved.length!==1)throw fail(409,'No se confirmó el guardado de la clave.');
        return respond(res,200,{remembered:true});
      }
      if(action==='playback'&&['GET','POST'].includes(req.method)){
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.playback';
        const rows=await request(query+'&select=payload','GET',undefined,s.token);
        if(!Array.isArray(rows)||rows.length>1)throw fail(502,'Ajustes no disponibles.');
        const old=rows[0]?.payload;
        if(rows.length&&(!old||!listIdOk(old.revision)||!cleanPlayback(old.values)))throw fail(409,'Ajustes existentes no válidos; se conservan.');
        const state=old||{revision:null,values:{}};
        if(req.method==='GET')return respond(res,200,{playback:state});
        const b=await body(req,48000),patch=cleanPlayback(b.patch);
        if(!patch||!Object.keys(patch).length)throw fail(400,'Ajustes no válidos.');
        if(b.revision!==state.revision)throw fail(409,'Los ajustes cambiaron en otro dispositivo.');
        const prior=state.revision;state.revision=crypto.randomUUID();state.values={...state.values,...patch};
        if(Buffer.byteLength(JSON.stringify(state))>245000)throw fail(413,'El almacenamiento de ajustes personales alcanzó su límite.');
        const record={payload:state,updated_at:new Date(clock()).toISOString()};
        const saved=prior===null?await request('/rest/v1/woodstock_private_memory','POST',{...record,user_id:row.user_id,kind:'playback'},s.token,'return=representation'):await request(query+'&'+encodeURIComponent('payload->>revision')+'=eq.'+prior,'PATCH',record,s.token,'return=representation');
        if(!Array.isArray(saved)||saved.length!==1)throw fail(409,'Los ajustes cambiaron en otro dispositivo.');
        return respond(res,200,{playback:state});
      }
      if(action==='preferences'&&['GET','POST'].includes(req.method)){
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.preferences';
        const rows=await request(query+'&select=payload','GET',undefined,s.token);
        if(!Array.isArray(rows)||rows.length>1)throw fail(502,'Preferencias no disponibles.');
        const old=rows[0]?.payload;
        const validTerm=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=80&&!/[\u0000-\u001f\u007f]/.test(v);
        if(rows.length&&(!old||!listIdOk(old.revision)||!Array.isArray(old.terms)||old.terms.length>24||old.terms.some(v=>!validTerm(v))))throw fail(409,'Preferencias existentes no válidas; se conservan.');
        const state=old||{revision:null,terms:[]};
        if(req.method==='GET')return respond(res,200,{preferences:state});
        const b=await body(req,4096),op=b.operation;
        if(b.revision!==state.revision)throw fail(409,'Las preferencias cambiaron. Actualiza antes de continuar.');
        if(!op||typeof op!=='object')throw fail(400,'Operación no válida.');
        const term=typeof op.term==='string'?op.term.trim():'';
        if(op.type==='clear')state.terms=[];
        else if(op.type==='replace'&&validTerm(term)&&validTerm(op.next)){
          const i=state.terms.findIndex(v=>v.toLowerCase()===term.toLowerCase());
          if(i<0||state.terms.some((v,j)=>j!==i&&v.toLowerCase()===op.next.toLowerCase()))throw fail(400,'Gusto no encontrado o duplicado.');
          state.terms[i]=op.next;
        }
        else if(['add','remove'].includes(op.type)&&validTerm(term)){
          state.terms=state.terms.filter(v=>v.toLowerCase()!==term.toLowerCase());
          if(op.type==='add'){if(state.terms.length>=24)throw fail(400,'Límite de gustos alcanzado.');state.terms.push(term);}
        }else throw fail(400,'Gusto musical no válido.');
        const prior=state.revision;state.revision=crypto.randomUUID();
        const record={payload:state,updated_at:new Date(clock()).toISOString()};
        const saved=prior===null
          ?await request('/rest/v1/woodstock_private_memory','POST',{...record,user_id:row.user_id,kind:'preferences'},s.token,'return=representation')
          :await request(query+'&'+encodeURIComponent('payload->>revision')+'=eq.'+prior,'PATCH',record,s.token,'return=representation');
        if(!Array.isArray(saved)||saved.length!==1)throw fail(409,'Las preferencias cambiaron. Actualiza antes de continuar.');
        return respond(res,200,{preferences:state});
      }
      if(action==='history'&&['GET','POST'].includes(req.method)){
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.music';
        const rows=await request(query+'&select=payload','GET',undefined,s.token);
        if(!Array.isArray(rows)||rows.length>1)throw fail(502,'Historial no disponible.');
        const old=rows[0]?.payload;
        if(rows.length&&(!old||!listIdOk(old.revision)||typeof old.enabled!=='boolean'||!validLegacyHistory(old.legacy)||!Array.isArray(old.events)||old.events.length>200||old.events.some(e=>!e||!listIdOk(e.id)||!trackIdOk(e.trackId)||typeof e.name!=='string'||e.name.length>180||!Number.isSafeInteger(e.at)||(e.outcome!==undefined&&!['finished','skipped'].includes(e.outcome)))))throw fail(409,'Historial existente no válido; se conserva intacto.');
        const state=old||{revision:null,enabled:true,events:[]};
        if(req.method==='GET')return respond(res,200,{history:state});
        const b=await body(req,4096),op=b.operation;
        if(!op||typeof op!=='object')throw fail(400,'Operación no válida.');
        if(op.type==='play'&&state.events.some(e=>e.id===op.id))return respond(res,200,{history:state});
        if(op.type==='outcome'&&(!listIdOk(op.id)||!['finished','skipped'].includes(op.outcome)))throw fail(400,'Resultado de reproducción no válido.');
        if(op.type==='outcome'&&(!state.enabled||!state.events.some(e=>e.id===op.id&&!e.outcome)))return respond(res,200,{history:state});
        if(b.revision!==state.revision)throw fail(409,'El historial cambió en otro dispositivo. Actualiza y vuelve a intentar.');
        if(op.type==='play'){
          if(!state.enabled)return respond(res,200,{history:state});
          if(!listIdOk(op.id)||!trackIdOk(op.trackId)||typeof op.name!=='string')throw fail(400,'Reproducción no válida.');
          const name=op.name.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,180);
          if(!name)throw fail(400,'Nombre no válido.');
          state.events=[{id:op.id,trackId:op.trackId,name,at:clock()},...state.events].slice(0,200);
        }else if(op.type==='outcome'){state.events=state.events.map(e=>e.id===op.id?{...e,outcome:op.outcome}:e);}
        else if(op.type==='enable'&&typeof op.value==='boolean')state.enabled=op.value;
        else if(op.type==='clear'){state.events=[];delete state.legacy;}
        else throw fail(400,'Operación no válida.');
        const prior=state.revision;state.revision=crypto.randomUUID();
        const record={payload:state,updated_at:new Date(clock()).toISOString()};
        const saved=prior===null
          ?await request('/rest/v1/woodstock_private_memory','POST',{...record,user_id:row.user_id,kind:'music'},s.token,'return=representation')
          :await request(query+'&'+encodeURIComponent('payload->>revision')+'=eq.'+prior,'PATCH',record,s.token,'return=representation');
        if(!Array.isArray(saved)||saved.length!==1)throw fail(409,'El historial cambió. Actualiza antes de continuar.');
        return respond(res,200,{history:state});
      }
      if(action==='collection'&&['GET','POST'].includes(req.method)){
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.personal_playlists';
        const rows=await request(query+'&select=payload','GET',undefined,s.token);
        if(!Array.isArray(rows)||rows.length>1)throw fail(502,'Colección no disponible.');
        const previous=rows.length?cleanCollection(rows[0].payload):null;
        if(rows.length&&!previous)throw fail(409,'Colección existente no válida; se conserva intacta.');
        const state=previous||{revision:null,favorites:[],playlists:[]};
        if(req.method==='GET')return respond(res,200,{collection:state});
        const b=await body(req,260000);
        if(b.revision!==state.revision)throw fail(409,'La colección cambió en otro dispositivo. Actualiza y vuelve a intentar.');
        collectionChange(state,b.operation,()=>crypto.randomUUID());
        const prior=state.revision;
        state.revision=crypto.randomUUID();
        if(Buffer.byteLength(JSON.stringify(state))>240000)throw fail(400,'La colección alcanzó su límite de almacenamiento.');
        const record={payload:state,updated_at:new Date(clock()).toISOString()};
        const saved=prior===null
          ?await request('/rest/v1/woodstock_private_memory','POST',{...record,user_id:row.user_id,kind:'personal_playlists'},s.token,'return=representation')
          :await request(query+'&'+encodeURIComponent('payload->>revision')+'=eq.'+prior,'PATCH',record,s.token,'return=representation');
        if(!Array.isArray(saved)||saved.length!==1)throw fail(409,'La colección cambió. Actualiza antes de continuar.');
        return respond(res,200,{collection:state});
      }
      if(action==='conversation'&&['GET','POST'].includes(req.method)){
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.conversation';
        const rows=await request(query+'&select=payload','GET',undefined,s.token);
        if(!Array.isArray(rows)||rows.length>1)throw fail(502,'Memoria conversacional no disponible.');
        const old=rows[0]?.payload,validText=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=600&&!/[\u0000-\u001f\u007f]/.test(v);
        if(rows.length&&(!old||!listIdOk(old.revision)||typeof old.enabled!=='boolean'||!Array.isArray(old.notes)||old.notes.length>30||old.notes.some(n=>!n||!listIdOk(n.id)||!validText(n.text)||!Number.isSafeInteger(n.at))))throw fail(409,'Memoria existente no válida; se conserva intacta.');
        const state=old||{revision:null,enabled:false,notes:[]};
        if(req.method==='GET')return respond(res,200,{conversation:state});
        const b=await body(req,4096),op=b.operation;
        if(b.revision!==state.revision)throw fail(409,'La memoria cambió en otro dispositivo. Actualiza antes de continuar.');
        if(!op||typeof op!=='object')throw fail(400,'Operación no válida.');
        if(op.type==='enable'&&typeof op.value==='boolean')state.enabled=op.value;
        else if(op.type==='clear')state.notes=[];
        else if(op.type==='remove'&&listIdOk(op.id))state.notes=state.notes.filter(n=>n.id!==op.id);
        else if(op.type==='note'){
          if(!state.enabled)throw fail(403,'Activa tu memoria antes de guardar.');
          const value=typeof op.text==='string'?op.text.trim():'';
          if(!validText(value)||state.notes.length>=30)throw fail(400,'Escribe una nota de 1 a 600 caracteres y conserva hasta 30.');
          state.notes.unshift({id:crypto.randomUUID(),text:value,at:clock()});
        }else throw fail(400,'Operación no válida.');
        const prior=state.revision;state.revision=crypto.randomUUID();
        const record={payload:state,updated_at:new Date(clock()).toISOString()};
        const saved=prior===null
          ?await request('/rest/v1/woodstock_private_memory','POST',{...record,user_id:row.user_id,kind:'conversation'},s.token,'return=representation')
          :await request(query+'&'+encodeURIComponent('payload->>revision')+'=eq.'+prior,'PATCH',record,s.token,'return=representation');
        if(!Array.isArray(saved)||saved.length!==1)throw fail(409,'La memoria cambió. Actualiza antes de continuar.');
        return respond(res,200,{conversation:state});
      }
      return respond(res,404,{error:'Operación no disponible.'});
    }catch(e){return respond(res,e.status||502,{error:e.status?e.message:'Servicio de cuentas no disponible.'});}
  }
  return {enabled,handle};
}
const gateway=createAccountGateway(process.env,fetch,Date.now,require('./woodstock-r2'));
module.exports={...gateway,createAccountGateway,cleanCollection,collectionChange};

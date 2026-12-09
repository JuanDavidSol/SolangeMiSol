'use strict';
// Private account gateway. No admin/service key, no tokens or passwords in browser storage.
// Feature stays disabled until two account emails, an HTTPS origin and a public Auth key are configured.
const crypto=require('node:crypto');
const security=require('./security');
const kinds=new Set(['music','conversation','preferences','favorites','personal_playlists']);
function createAccountGateway(env=process.env,fetcher=fetch,clock=Date.now){
  const base=env.WOODSTOCK_ACCOUNT_URL||env.WOODSTOCK_MEMORY_URL||'',key=env.WOODSTOCK_ACCOUNT_PUBLIC_KEY||'';
  const emails=[env.WOODSTOCK_ACCOUNT_1_EMAIL||'',env.WOODSTOCK_ACCOUNT_2_EMAIL||''].map(v=>v.trim().toLowerCase());
  const origin=env.WOODSTOCK_ACCOUNT_ORIGIN||'';
  let publicKey=key.startsWith('sb_publishable_');
  if(!publicKey&&key.split('.').length===3){try{publicKey=JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon';}catch{}}
  const enabled=/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base)&&publicKey&&key.length>24&&/^https:\/\/[^/?#]+$/.test(origin)&&emails.every(e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))&&emails[0]!==emails[1];
  const sessions=new Map(),cookie='woodstock_account',path='/api/woodstock-account';
  const fail=(status,message)=>Object.assign(new Error(message),{status});
  const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
  const setCookie=(res,id='',seconds=0)=>res.setHeader('Set-Cookie',cookie+'='+id+'; Path='+path+'; HttpOnly; Secure; SameSite=Strict; Max-Age='+seconds);
  function readId(req){const v=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1)||'';return /^[0-9a-f]{64}$/.test(v)?v:'';}
  function session(req){const id=readId(req),s=sessions.get(id);if(s&&s.until>clock())return s;sessions.delete(id);return null;}
  function drop(req,res){sessions.delete(readId(req));setCookie(res);}
  function passwordOk(v){return typeof v==='string'&&v.length>=12&&v.length<=128;}
  function slotOf(v){return v===1||v===2?v:0;}
  async function request(endpoint,method='GET',body,token,prefer){
    const r=await fetcher(base+endpoint,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(prefer?{Prefer:prefer}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    if(!r.ok)throw fail(r.status===429?429:r.status>=500?502:401,r.status===429?'Demasiadas solicitudes. Intenta más tarde.':r.status>=500?'Servicio de cuentas no disponible.':'No se pudo verificar la solicitud.');
    const text=await r.text();return text?JSON.parse(text):null;
  }
  async function identity(token,expectedSlot){
    const user=await request('/auth/v1/user','GET',undefined,token);
    if(!/^[0-9a-f-]{36}$/i.test(user?.id||'')||!user.email_confirmed_at)throw fail(401,'Cuenta no verificada.');
    const rows=await request('/rest/v1/woodstock_accounts?select=user_id,slot,display_name,avatar_jpeg&user_id=eq.'+user.id,'GET',undefined,token);
    const row=Array.isArray(rows)&&rows.length===1?rows[0]:null;
    if(!row||row.user_id!==user.id||!slotOf(row.slot)||(expectedSlot&&row.slot!==expectedSlot)||String(user.email||'').toLowerCase()!==emails[row.slot-1])throw fail(403,'Esta cuenta no corresponde al perfil elegido.');
    return row;
  }
  function start(req,res,auth,row){
    if(typeof auth.access_token!=='string'||!Number.isFinite(auth.expires_in)||auth.expires_in<=0)throw fail(401,'Sesión no válida.');
    drop(req,res);const now=clock();
    for(const [id,s] of sessions)if(s.until<=now)sessions.delete(id);
    if(sessions.size>=500)sessions.delete(sessions.keys().next().value);
    const id=crypto.randomBytes(32).toString('hex'),seconds=Math.floor(Math.min(auth.expires_in,3600));
    sessions.set(id,{token:auth.access_token,userId:row.user_id,slot:row.slot,until:now+seconds*1000});
    setCookie(res,id,seconds);
  }
  async function body(req,max=300000){
    let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)throw fail(413,'Solicitud demasiado grande.');chunks.push(chunk);}
    try{const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error();return obj;}catch{throw fail(400,'Solicitud no válida.');}
  }
  function profile(row){return {slot:row.slot,displayName:row.display_name,avatar:row.avatar_jpeg||null};}
  async function handle(req,res,url){
    const action=url.pathname.slice(path.length+1);
    if(action==='status'&&req.method==='GET')return respond(res,200,{enabled});
    if(!enabled)return respond(res,503,{error:'Acceso de cuentas aún no configurado.'});
    // Browser mutations require exact trusted origin and JSON, not cross-site forms.
    if(req.method!=='GET'&&(req.headers.origin!==origin||!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')))return respond(res,403,{error:'Origen no permitido.'});
    try{
      if(action==='login'&&req.method==='POST'){
        const b=await body(req,4096),slot=slotOf(b.slot);
        if(!slot||typeof b.password!=='string'||!b.password||b.password.length>128)throw fail(400,'Datos de acceso no válidos.');
        if(!security.limit('woodstock-login:'+security.ip(req),12,60000)||!security.limit('woodstock-login-slot:'+slot,30,60000))throw fail(429,'Demasiados intentos.');
        const auth=await request('/auth/v1/token?grant_type=password','POST',{email:emails[slot-1],password:b.password});
        const row=await identity(auth.access_token,slot);start(req,res,auth,row);return respond(res,200,{profile:profile(row)});
      }
      if(action==='recover'&&req.method==='POST'){
        const b=await body(req,4096),slot=slotOf(b.slot);
        if(!slot)throw fail(400,'Perfil no válido.');
        if(!security.limit('woodstock-recover:'+security.ip(req),4,600000)||!security.limit('woodstock-recover-slot:'+slot,3,600000))throw fail(429,'Demasiadas solicitudes.');
        await request('/auth/v1/recover','POST',{email:emails[slot-1]});return respond(res,200,{ok:true});
      }
      if(action==='reset'&&req.method==='POST'){
        const b=await body(req,4096),slot=slotOf(b.slot);
        if(!slot||!passwordOk(b.password)||typeof b.code!=='string'||!/^\d{6}$/.test(b.code))throw fail(400,'Código de seis dígitos y contraseña de 12 a 128 caracteres requeridos.');
        if(!security.limit('woodstock-reset:'+security.ip(req),8,600000)||!security.limit('woodstock-reset-slot:'+slot,10,600000))throw fail(429,'Demasiados intentos.');
        const auth=await request('/auth/v1/verify','POST',{email:emails[slot-1],token:b.code,type:'recovery'});
        const row=await identity(auth.access_token,slot);
        await request('/auth/v1/user','PUT',{password:b.password},auth.access_token);
        for(const [id,s] of sessions)if(s.userId===row.user_id)sessions.delete(id);
        // Revoke refresh sessions after reset; this gateway never keeps refresh tokens.
        let revoked=true;try{await request('/auth/v1/logout?scope=global','POST',undefined,auth.access_token);}catch{revoked=false;}
        const current=session(req);if(!current||current.userId===row.user_id)drop(req,res);
        return respond(res,200,{ok:true,sessionsRevoked:revoked});
      }
      if(action==='logout'&&req.method==='POST'){
        const s=session(req);if(s&&req.headers['x-woodstock-slot']!==String(s.slot))throw fail(409,'El perfil activo cambió en otra pestaña.');drop(req,res);if(s){try{await request('/auth/v1/logout?scope=local','POST',undefined,s.token);}catch{}}
        return respond(res,200,{ok:true});
      }
      const s=session(req);if(!s)throw fail(401,'Inicia sesión.');
      const row=await identity(s.token,s.slot);if(row.user_id!==s.userId)throw fail(403,'Sesión no válida.');
      if(action==='me'&&req.method==='GET')return respond(res,200,{profile:profile(row)});
      if(req.headers['x-woodstock-slot']!==String(row.slot))throw fail(409,'El perfil activo cambió en otra pestaña.');
      if(action==='profile'&&req.method==='POST'){
        const b=await body(req),name=typeof b.displayName==='string'?b.displayName.trim():'',avatar=b.avatar;
        if(!name||name.length>32||/[\u0000-\u001f\u007f]/.test(name)||!(avatar===null||typeof avatar==='string'&&avatar.length<=180000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)))throw fail(400,'Nombre o foto no válidos.');
        const rows=await request('/rest/v1/woodstock_accounts?user_id=eq.'+row.user_id,'PATCH',{display_name:name,avatar_jpeg:avatar},s.token,'return=representation');
        if(!Array.isArray(rows)||rows.length!==1)throw fail(403,'No se pudo actualizar el perfil.');
        return respond(res,200,{profile:profile(rows[0])});
      }
      if(action==='memory'){
        const kind=url.searchParams.get('kind');if(!kinds.has(kind))throw fail(400,'Tipo de memoria no válido.');
        const query='/rest/v1/woodstock_private_memory?user_id=eq.'+row.user_id+'&kind=eq.'+kind;
        if(req.method==='GET'){const rows=await request(query+'&select=payload,updated_at','GET',undefined,s.token);return respond(res,200,{memory:rows?.[0]||null});}
        if(req.method==='POST'){
          const b=await body(req);if(!b.payload||typeof b.payload!=='object'||Array.isArray(b.payload)||Buffer.byteLength(JSON.stringify(b.payload))>240000)throw fail(400,'Memoria no válida.');
          const rows=await request('/rest/v1/woodstock_private_memory?on_conflict=user_id,kind','POST',{user_id:row.user_id,kind,payload:b.payload,updated_at:new Date(clock()).toISOString()},s.token,'resolution=merge-duplicates,return=representation');
          if(!Array.isArray(rows)||rows.length!==1)throw fail(403,'No se pudo guardar la memoria.');
          return respond(res,200,{ok:true});
        }
        if(req.method==='DELETE'){await request(query,'DELETE',undefined,s.token,'return=minimal');return respond(res,200,{ok:true});}
      }
      return respond(res,404,{error:'Operación no disponible.'});
    }catch(e){return respond(res,e.status||502,{error:e.status?e.message:'Servicio de cuentas no disponible.'});}
  }
  return {enabled,handle};
}
const gateway=createAccountGateway();
module.exports={...gateway,createAccountGateway};

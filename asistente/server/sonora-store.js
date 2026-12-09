'use strict';
// Biblioteca musical opcional. SOLO funciona al configurar una carpeta realmente persistente
// (Render Disk o volumen equivalente) y SONORA_LIBRARY_TOKEN.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { once } = require('events');
const githubStore = require('./sonora-github');
const memoryStore = require('./woodstock-memory');
const accountGateway = require('./woodstock-accounts');
const r2Store = require('./woodstock-r2');
const identifyStore = require('./woodstock-identify');
const acousticStore = require('./woodstock-acoustic');
console.info('[Woodstock acústico] Motor local '+(acousticStore.engineReady()?'disponible':'no disponible')+'; credenciales '+(acousticStore.enabled?'configuradas':'pendientes')+'.');
const security = require('./security');
if(r2Store.enabled)r2Store.verify().catch(()=>{});

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_TRACKS = 200;
const DIR = process.env.SONORA_STORAGE_DIR || '';
const TOKEN = process.env.SONORA_LIBRARY_TOKEN || '';
const diskEnabled = path.isAbsolute(DIR) && TOKEN.length >= 16;
const enabled = (githubStore.enabled || r2Store.enabled) && TOKEN.length >= 16 || diskEnabled;
const provider = githubStore.enabled && TOKEN.length >= 16 ? 'github' : diskEnabled ? 'disk' : 'none';
const MIMES = Object.freeze({
  '.mp3':'audio/mpeg', '.m4a':'audio/mp4', '.wav':'audio/wav', '.ogg':'audio/ogg',
  '.flac':'audio/flac', '.aac':'audio/aac', '.opus':'audio/ogg'
});
function reply(res, code, payload) {
  if (res.headersSent) return;
  res.writeHead(code, {
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer'
  });
  res.end(JSON.stringify(payload));
}
function authorized(req) {
  const value = req.headers['x-sonora-library-token'];
  if (typeof value !== 'string' || value.length < 1 || value.length > 300) return false;
  const expected = crypto.createHash('sha256').update(TOKEN).digest();
  const received = crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(expected, received);
}
// Limited, signed session for native audio requests; never accepts a library password in a URL.
const streamCookie='woodstock_stream';
const streamPath='/api/sonora/r2/stream';
function streamSignature(value){return crypto.createHmac('sha256',TOKEN).update('woodstock-stream-v1:'+value).digest('hex');}
function streamSession(res,clear=false){
  const value=String(Date.now()+3600000)+'.'+crypto.randomBytes(16).toString('hex');
  res.setHeader('Set-Cookie',streamCookie+'='+(clear?'':value+'.'+streamSignature(value))+'; Path='+streamPath+'; HttpOnly; Secure; SameSite=Strict; Max-Age='+(clear?0:3600));
}
function streamAuthorized(req){
  const cookie=String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(streamCookie+'='));
  const match=/^(\d{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(cookie?.slice(streamCookie.length+1)||'');
  if(!match||Number(match[1])<Date.now()||Number(match[1])>Date.now()+3600000)return false;
  return crypto.timingSafeEqual(Buffer.from(match[3],'hex'),Buffer.from(streamSignature(match[1]+'.'+match[2]),'hex'));
}
function sameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; }
  catch (_) { return false; }
}
function safeName(input) {
  const last = String(input || '').split(/[\\/]/).pop();
  return last.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim().slice(0, 145);
}
async function list() {
  let entries;
  try { entries = await fs.promises.readdir(DIR); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const results = [];
  for (const file of entries.filter(name => /^[a-f0-9]{24}\.json$/.test(name)).slice(0, MAX_TRACKS)) {
    try {
      const track = JSON.parse(await fs.promises.readFile(path.join(DIR, file), 'utf8'));
      if (track && /^[a-f0-9]{24}$/.test(track.id) && track.size <= MAX_BYTES) results.push(track);
    } catch (_) { /* ignorar metadatos dañados */ }
  }
  return results.sort((a, b) => a.added - b.added);
}
async function upload(req, res, url) {
  const length = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_BYTES)
    return reply(res, 413, {error:'Archivo vacío o mayor de 20 MB (o tamaño desconocido).'});
  const name = safeName(url.searchParams.get('name') || 'archivo');
  const ext = path.extname(name).toLowerCase();
  if (!name || !MIMES[ext]) return reply(res, 415, {error:'Solo se aceptan archivos MP3, M4A, WAV, OGG, FLAC, AAC u OPUS.'});
  if ((await list()).length >= MAX_TRACKS) return reply(res, 507, {error:'La biblioteca ya tiene 200 canciones.'});
  await fs.promises.mkdir(DIR, {recursive:true, mode:0o700});
  const id = crypto.randomBytes(12).toString('hex');
  const temporary = path.join(DIR, id + '.partial');
  const target = path.join(DIR, id + '.audio');
  const sink = fs.createWriteStream(temporary, {flags:'wx', mode:0o600});
  let written = 0;
  try {
    for await (const chunk of req) {
      written += chunk.length;
      if (written > MAX_BYTES) throw Object.assign(new Error('Archivo demasiado grande'), {status:413});
      if (!sink.write(chunk)) await once(sink, 'drain');
    }
    if (written !== length) throw Object.assign(new Error('Carga incompleta'), {status:400});
    await new Promise((resolve,reject) => {
      sink.once('error', reject);
      sink.end(resolve);
    });
    await fs.promises.rename(temporary, target);
    const metadata = {id, name, size:written, mime:MIMES[ext], added:Date.now()};
    await fs.promises.writeFile(path.join(DIR, id+'.json'), JSON.stringify(metadata), {flag:'wx', mode:0o600});
    return reply(res, 201, {ok:true, track:metadata});
  } catch (error) {
    sink.destroy();
    await Promise.all([temporary,target].map(p=>fs.promises.unlink(p).catch(()=>{})));
    return reply(res, error.status || 500, {error:error.status ? error.message : 'No se pudo guardar el audio. Comprueba el espacio del disco persistente.'});
  }
}
async function download(res, id) {
  try {
    const meta = JSON.parse(await fs.promises.readFile(path.join(DIR,id+'.json'),'utf8'));
    const file = path.join(DIR,id+'.audio');
    const stat = await fs.promises.stat(file);
    res.writeHead(200,{
      'Content-Type':Object.values(MIMES).includes(meta.mime) ? meta.mime : 'application/octet-stream',
      'Content-Length':stat.size, 'Cache-Control':'private, no-store',
      'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'
    });
    return fs.createReadStream(file).pipe(res);
  } catch (_) { return reply(res,404,{error:'La canción ya no está disponible.'}); }
}
module.exports = async function handleSonora(req,res,url) {
  const p=url.pathname;
  // Account mode retires both legacy shared-memory endpoints, not shared audio.
  // An explicit deployment flag keeps them closed even if account configuration fails.
  const privateOnly=accountGateway.enabled||process.env.WOODSTOCK_PRIVATE_ONLY==='true';
  if(privateOnly&&(p==='/api/sonora/memory'||p==='/api/sonora/r2/connect'))
    return reply(res,410,{error:'La memoria anterior se ha retirado. Entra en tu perfil privado de Woodstock.'});
  if(p==='/api/sonora/status' && req.method==='GET')
    return reply(res,200,{enabled,maxFileMB:20,maxTracks:provider==='github'?githubStore.MAX_TRACKS:MAX_TRACKS,private:true,provider,r2Enabled:r2Store.enabled&&TOKEN.length>=16,r2Verified:r2Store.health().verified,streamingEnabled:r2Store.enabled&&TOKEN.length>=16,acousticEnabled:acousticStore.enabled&&acousticStore.engineReady()&&TOKEN.length>=16,acousticLinkEnabled:acousticStore.enabled&&r2Store.enabled&&TOKEN.length>=16,memoryEnabled:!privateOnly&&await memoryStore.ready()});
  if(p.startsWith('/api/sonora/fingerprint-engine/'))return acousticStore.serveEngine(req,res,url,reply);
  if(p==='/api/sonora/enrich'&&req.method==='GET'){
    if(!sameSite(req)||req.headers['x-woodstock-identify']!=='1'||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return reply(res,403,{error:'Origen no permitido.'});
    if(!security.limit('woodstock-enrich:'+security.ip(req),20,60000))return reply(res,429,{error:'Demasiadas consultas de ficha.'});
    return identifyStore.handleEnrich(req,res,url,reply);
  }
  if(p==='/api/sonora/identify'&&req.method==='GET'){
    if(!sameSite(req)||req.headers['x-woodstock-identify']!=='1'||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return reply(res,403,{error:'Origen no permitido.'});
    if(!security.limit('woodstock-identify:'+security.ip(req),40,60000))return reply(res,429,{error:'Demasiadas consultas de identificación.'});
    return identifyStore.handle(req,res,url,reply);
  }
  if(!enabled) return reply(res,503,{error:'Biblioteca compartida no configurada. Conecta un repositorio privado GitHub o un disco persistente y define SONORA_LIBRARY_TOKEN.'});
  if(!sameSite(req)) return reply(res,403,{error:'Solicitud de origen no permitido.'});
  if(p===streamPath+'/logout'&&req.method==='POST'){
    streamSession(res,true);return reply(res,200,{ok:true});
  }
  if(/^\/api\/sonora\/r2\/stream\/[a-f0-9]{64}$/.test(p)&&['GET','HEAD'].includes(req.method)){
    if(!streamAuthorized(req))return reply(res,401,{error:'Conecta tu biblioteca privada.'});
    return r2Store.handle(req,res,url,reply);
  }
  if(!authorized(req)) return reply(res,401,{error:'Contraseña de la biblioteca incorrecta.'});
  if(p==='/api/sonora/r2/tracks'&&req.method==='GET'&&r2Store.enabled)streamSession(res);

  if(p==='/api/sonora/acoustic/link'){
    if(!security.limit('woodstock-acoustic-link:'+security.ip(req),req.method==='POST'?5:30,60000))return reply(res,429,{error:'Demasiadas consultas de vinculación.'});
    return acousticStore.handleLink(req,res,url,reply);
  }
  if(p==='/api/sonora/acoustic'){
    if(!security.limit('woodstock-acoustic:'+security.ip(req),30,60000))return reply(res,429,{error:'Demasiadas consultas acústicas.'});
    return acousticStore.handle(req,res,url,reply);
  }
  if(p==='/api/sonora/memory') return memoryStore.handle(req,res,url,reply);
  if(p.startsWith('/api/sonora/r2/')) return r2Store.handle(req,res,url,reply);
  if(provider==='github') return githubStore.handle(req,res,url,reply);
  if(provider==='none')return reply(res,503,{error:'Biblioteca anterior no configurada.'});
  if(p==='/api/sonora/tracks' && req.method==='GET')
    return reply(res,200,await list());
  if(p==='/api/sonora/tracks' && req.method==='POST')
    return upload(req,res,url);
  const matched=/^\/api\/sonora\/tracks\/([a-f0-9]{24})\/audio$/.exec(p);
  if(matched && req.method==='GET') return download(res,matched[1]);
  return false;
};

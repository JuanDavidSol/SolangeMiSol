'use strict';
// Read-only deployment smoke test. Known public fingerprint from
// https://acoustid.org/webservice (duration 641; documented expected AcoustID).
// No personal audio, no writes, no credentials or fingerprint in logs.
const fingerprint='AQABz0qUkZK4oOfhL-CPc4e5C_wW2H2QH9uDL4cvoT8UNQ-eHtsE8cceeFJx-LiiHT-aPzhxoc-Opj_eI5d2hOFyMJRzfDk-QSsu7fBxqZDMHcfxPfDIoPWxv9C1o3yg44d_3Df2GJaUQeeR-cb2HfaPNsdxHj2PJnpwPMN3aPcEMzd-_MeB_Ej4D_CLP8ghHjkJv_jh_UDuQ8xnILwunPg6hF2R8HgzvLhxHVYP_ziJX0eKPnIE1UePMByDJyg7wz_6yELsB8n4oDmDa0Gv40hf6D3CE3_wH6HFaxCPUD9-hNeF5MfWEP3SCGym4-SxnXiGs0mRjEXD6fgl4LmKWrSChzzC33ge9PB3otyJMk-IVC6R8MTNwD9qKQ_CC8kPv4THzEGZS8GPI3x0iGVUxC1hRSizC5VzoamYDi-uR7iKPhGSI82PkiWeB_eHijvsaIWfBCWH5AjjCfVxZ1TQ3CvCTclGnEMfHbnZFA8pjD6KXwd__Cn-Y8e_I9cq6CR-4S9KLXqQcsxxoWh3eMxiHI6TIzyPv0M43YHz4yte-Cv-4D16Hv9F9C9SPUdyGtZRHV-OHEeeGD--BKcjVLOK_NCDXMfx44dzHEiOZ0Z44Rf6DH5R3uiPj4d_PKolJNyRJzyu4_CTD2WOvzjKH9GPb4cUP1Av9EuQd8fGCFee4JlRHi18xQh96NLxkCgfWFKOH6WGeoe4I3za4c5hTscTPEZTES1x8kE-9MQPjT8a8gh5fPgQZtqCFj9MDvp6fDx6NCd07bjx7MLR9AhtnFnQ70GjOcV0opmm4zpY3SOa7HiwdTtyHa6NC4e-HN-OfC5-OP_gLe2QDxfUCz_0w9l65HiPAz9-IaGOUA7-4MZ5CWFOlIfe4yUa6AiZGxf6w0fFxsjTOdC6Itbh4mGD63iPH9-RFy909XAMj7mC5_BvlDyO6kGTZKJxHUd4NDwuZUffw_5RMsde5CWkJAgXnDReNEaP6DTOQ65yaD88HoeX8fge-DSeHo9Qa8cTHc80I-_RoHxx_UHeBxrJw62Q34Kd7MEfpCcu6BLeB1ePw6OO4sOF_sHhmB504WWDZiEu8sKPpkcfCT9xfej0o0lr4T5yNJeOvjmu40w-TDmqHXmYgfFhFy_M7tD1o0cO_B2ms2j-ACEEQgQgAIwzTgAGmBIKIImNQAABwgQATAlhDGCCEIGIIM4BaBgwQBogEBIOESEIA8ARI5xAhxEFmAGAMCKAURKQQpQzRAAkCCBQEAKkQYIYIQQxCixCDADCABMAE0gpJIgyxhEDiCKCCIGAEIgJIQByAhFgGACCACMRQEyBAoxQiHiCBCFOECQFAIgAABR2QAgFjCDMA0AUMIoAIMChQghChASGEGeYEAIAIhgBSErnJPPEGWYAMgw05AhiiGHiBBBGGSCQcQgwRYJwhDDhgCSCSSEIQYwILoyAjAIigBFEUQK8gAYAQ5BCAAjkjCCAEEMZAUQAZQCjCCkpCgFMCCiIcVIAZZgilAQAiSHQECOcQAQIc4QClAHAjDDGkAGAMUoBgyhihgEChFCAAWEIEYwIJYwViAAlHCBIGEIEAEIQAoBwwgwiEBAEEEOoEwBY4wRwxAhBgAcKAESIQAwwIowRFhoBhAE';
const expected='9ff43b6a-4f16-427c-93c2-92307ca505e0';
async function run(server){
  const token=process.env.SONORA_LIBRARY_TOKEN||'';
  const address=server.address();
  const base='http://'+(address.address==='::'?'[::1]':address.address==='0.0.0.0'?'127.0.0.1':address.address.includes(':')?'['+address.address+']':address.address)+':'+address.port;
  const say=(name,value)=>console.info('[Woodstock prueba real] '+name+': '+value);
  // Check only public account readiness and redirect, without logging names, photos or credentials.
  try{
    const entry=await fetch(base+'/woodstock.html',{redirect:'manual',signal:AbortSignal.timeout(10000)});
    say('Entrada de perfiles',entry.status===302&&entry.headers.get('location')==='/woodstock-account-preview.html'?'OK':'ERROR HTTP '+entry.status);await entry.body?.cancel();
    const account=await fetch(base+'/api/woodstock-account/status',{signal:AbortSignal.timeout(20000)});
    const directory=await account.json();
    say('Cuentas privadas',account.ok&&directory.enabled===true&&directory.profiles?.length===2?'OK dos perfiles':'NO DISPONIBLE');
  }catch{say('Cuentas privadas','NO CONFIRMADO');}
  // Verify the shared Gemini credential without emitting the key or Google response.
  const geminiKey=String(process.env.WOODSTOCK_GEMINI_API_KEY||'').trim();
  if(!geminiKey)say('Gemini compartido','SIN CONFIGURAR');
  else if(!/^(?:[A-Za-z0-9_-]{20,256}|AQ\.[A-Za-z0-9_-]{16,1020})$/.test(geminiKey))say('Gemini compartido','FORMATO INVALIDO');
  else try{
    const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',{headers:{'x-goog-api-key':geminiKey},redirect:'error',signal:AbortSignal.timeout(12000)});
    await r.body?.cancel();say('Gemini compartido',r.ok?'OK acceso a Google':'ERROR HTTP '+r.status);
  }catch{say('Gemini compartido','ERROR de conexion');}
  if(!process.env.WOODSTOCK_ACOUSTID_APP_KEY||!process.env.WOODSTOCK_ACOUSTID_USER_KEY||token.length<16)return;
  const call=(route,options={})=>fetch(base+'/api/sonora/'+route,{...options,redirect:'error',signal:AbortSignal.timeout(90000)});
  try{
    const status=await call('status');const config=await status.json();
    say('Configuración',status.ok&&config.acousticEnabled?'OK':'ERROR');
    const js=await call('fingerprint-engine/rusty_chromaprint_wasm_bg.js');
    const wasm=await call('fingerprint-engine/rusty_chromaprint_wasm_bg.wasm');
    const source=await js.text(),bytes=await wasm.arrayBuffer();
    await WebAssembly.compile(bytes);
    say('Motor HTTP',js.ok&&wasm.ok&&source.includes('Fingerprinter')&&wasm.headers.get('content-type')==='application/wasm'?'OK':'ERROR');
    const body=JSON.stringify({fingerprint,duration:641});
    const denied=await call('acoustic',{method:'POST',headers:{'content-type':'application/json'},body});
    await denied.body?.cancel();
    say('Protección sin contraseña',denied.status===401?'OK':'ERROR HTTP '+denied.status);
    // Separate application validation from user validation, without exposing either key.
    const app=(process.env.WOODSTOCK_ACOUSTID_APP_KEY||'').trim();
    const user=(process.env.WOODSTOCK_ACOUSTID_USER_KEY||'').trim();
    const probe=async(route,headers,params)=>{
      try{
        const response=await fetch('https://api.acoustid.org/v2/'+route,{method:'POST',redirect:'error',headers:{...headers,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),signal:AbortSignal.timeout(12000)});
        const data=await response.json().catch(()=>null);
        return data?.status==='ok'?{ok:true,state:data.key?.state,match:data.results?.some(r=>r.id===expected)}:{ok:false,code:Number(data?.error?.code)||response.status};
      }catch{return {ok:false,code:0};}
    };
    const appProbe=await probe('lookup',{'Acoustid-App-Key':app},{trackid:expected});
    say('Clave aplicación aislada',appProbe.ok?'OK': 'ERROR '+appProbe.code);
    if(appProbe.ok||appProbe.code===21){
      const userProbe=await probe('user/link_status',{'Acoustid-App-Key':app,'Acoustid-User-Key':user},{});
      say('Estado clave usuario',userProbe.ok&&['approved','pending','unknown','revoked','expired','declined'].includes(userProbe.state)?userProbe.state:'ERROR '+(userProbe.code||0));
    }
    const linkCheck=await call('acoustic/link',{headers:{'x-sonora-library-token':token}});
    const linkData=await linkCheck.json();
    say('Vinculación privada',linkCheck.ok&&['approved','pending','declined','expired','revoked','unknown'].includes(linkData.state)&&!linkData.key? 'OK estado '+linkData.state:'ERROR HTTP '+linkCheck.status);
    const linkDenied=await call('acoustic/link');
    await linkDenied.body?.cancel();say('Vinculación sin contraseña',linkDenied.status===401?'OK':'ERROR HTTP '+linkDenied.status);
    const result=await call('acoustic',{method:'POST',headers:{'content-type':'application/json','x-sonora-library-token':token},body});
    if(!result.ok){say('AcoustID','ERROR HTTP '+result.status);await result.body?.cancel();return;}
    const data=await result.json();
    const match=data.metadata?.acousticId===expected||data.candidates?.some(r=>r.acousticId===expected);
    say('AcoustID',match?'OK coincidencia de referencia ('+data.status+')':'NO CONFIRMADO '+String(data.status).replace(/[^a-z-]/g,'')+' código '+(Number(data.code||data.httpStatus)||0));
    if(match&&data.metadata)say('Enriquecimiento',data.metadata.source==='AcoustID + MusicBrainz'?'MusicBrainz OK':'identidad acústica OK; créditos externos no confirmados');
    if(match&&data.metadata){
      const m=data.metadata;
      const q=new URLSearchParams({title:m.title,artist:m.artist,duration:'641',recordingId:m.recordingId||''});
      const enriched=await call('enrich?'+q,{headers:{'x-woodstock-identify':'1'}});
      const result=await enriched.json();
      say('Ficha musical',enriched.ok&&result.status==='enriched'?'OK campos '+Object.keys(result.metadata).filter(k=>!['title','artist'].includes(k)).join(','):'NO CONFIRMADO '+String(result.status||enriched.status).replace(/[^a-z0-9-]/g,''));
    }
    const example=await call('enrich?'+new URLSearchParams({title:'Young and Beautiful',artist:'Lana Del Rey',duration:'238'}),{headers:{'x-woodstock-identify':'1'}});
    const exampleData=await example.json();
    const writers=exampleData.metadata?.credits?.filter(c=>['writer','composer','lyricist'].includes(c.role)).map(c=>c.name.toLowerCase())||[];
    say('Créditos ejemplo público',writers.some(n=>n.includes('rick nowels'))&&writers.some(n=>n.includes('lana del rey')||n.includes('elizabeth grant'))?'OK autores Lana Del Rey y Rick Nowels':'NO CONFIRMADO '+writers.length+' créditos de autoría');
    const usage=await call('r2/usage',{headers:{'x-sonora-library-token':token}});
    await usage.body?.cancel();say('R2 lectura privada',usage.ok?'OK':'ERROR HTTP '+usage.status);
  }catch{say('Diagnóstico','ERROR de conexión o motor');}
}
module.exports={run};

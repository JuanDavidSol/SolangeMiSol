'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const {normalizeControlIntent:norm,voiceNumbers:num,contextualIntent:intent,contextualResolve:resolve,contextFresh:fresh,universalLibrarySelection:select,contextualQueuePlan:queuePlan,conversationalTrackQuestion:question,conversationalPreviousTrack:previous,conversationalHistoryQuestion:historyQuestion,contextualOrdinalIntent:ordinal,contextualMentionedTracks:mentions,contextualHistoryRows:historyRows,conversationalPreviousRecorded:recorded,contextualPlayAcceptance:accept,contextualTrackPlan:trackPlan}=new Function(slice('function djIntent(','function smartMixPlan(')+slice('function intelligenceIntent(','const readOnlyPlayerActions=')+slice('function cleanVoiceCommand(','function semanticMusicIntent(')+';return {normalizeControlIntent,voiceNumbers,contextualIntent,contextualResolve,contextFresh,universalLibrarySelection,contextualQueuePlan,conversationalTrackQuestion,conversationalPreviousTrack,conversationalHistoryQuestion,contextualOrdinalIntent,contextualMentionedTracks,contextualHistoryRows,conversationalPreviousRecorded,contextualPlayAcceptance,contextualTrackPlan};')();
let count=0;const check=fn=>{fn();count++;};
const now=1800000000000,state={settings:{crossfade:6,volume:.5},trackIds:['a','b','c'],activeId:'a'};
const g={kind:'goal',at:now,goal:{type:'universal-library',operation:'play',artist:'Lana Del Rey',window:'week',energy:'high',uniqueArtists:true,limit:10},ids:['a','b'],trackId:'a'};
const track={kind:'track',trackId:'a',at:now};
const fade={kind:'setting',target:'crossfade',value:6,at:now};
const volume={kind:'setting',target:'volume',value:.5,at:now};
const run=(s,a=g,st=state,t=now)=>resolve(intent(s,norm,num),a,st,t);
for(const s of ['Haz lo mismo, pero con canciones más tranquilas','Repite la selección con música más tranquila','Otra vez pero más tranquila']){
 check(()=>assert.deepEqual(run(s),{...g.goal,energy:'low',energyFilter:true},s));
}
for(const s of ['Haz lo mismo pero con canciones más energéticas','Haz lo mismo pero más alegres'])check(()=>assert.equal(run(s).energy,'high'));
for(const [s,n] of [['Haz lo mismo pero solo cinco canciones',5],['Repite la selección con 3 canciones',3],['Haz lo mismo de treinta canciones',30]])check(()=>assert.equal(run(s).limit,n,s));
check(()=>assert.equal(run('Haz lo mismo pero solo 31 canciones').type,'context-invalid'));
check(()=>assert.equal(run('Haz lo mismo pero que no haya escuchado hoy').window,'today'));
check(()=>assert.deepEqual(run('Otra selección').excludeIds,['a','b']));
check(()=>assert.deepEqual(run('Haz lo mismo'),g.goal));
check(()=>assert.equal(run('Haz lo mismo',{...g,goal:{...g.goal,operation:'playlist'}}).type,'context-invalid'));
for(const s of ['No, a cuatro segundos','No, mejor a 4 segundos','Mejor a 4 segundos','A cuatro segundos','Perdón, a 4 segundos'])check(()=>assert.deepEqual(run(s,fade),{type:'crossfade',value:4},s));
for(const s of ['Mejor al 40 por ciento','No, al cuarenta por ciento','Mejor al 40%'])check(()=>assert.deepEqual(run(s,volume),{type:'volume-set',value:.4},s));
check(()=>assert.equal(run('A 4 segundos',volume).type,'context-invalid'));
check(()=>assert.equal(run('A 16 segundos',fade).type,'context-invalid'));
check(()=>assert.equal(run('A 4 segundos',fade,{...state,settings:{crossfade:5}}).type,'context-invalid'));
for(const [s,op] of [['Ponla','play'],['Reproduce esa canción','play'],['Agrégala a la cola','queue'],['Márcala como favorita','favorite'],['Quítala de mis favoritas','unfavorite']]){
 check(()=>assert.deepEqual(run(s,track),{type:'context-track',id:'a',operation:op},s));
 check(()=>assert.equal(run(s,track,{...state,activeId:'b'}).type,'context-invalid'));
 check(()=>assert.equal(run(s,track,{...state,trackIds:['b']}).type,'context-invalid'));
}
check(()=>assert.deepEqual(run('Pon la que me pusiste antes',track,{...state,activeId:'b'}),{type:'context-track',id:'a',operation:'play'}));
for(const s of ['No la pongas','¿Cómo hago lo mismo?','Dime cómo reproducir esa canción','Haz lo mismo pero borra las canciones','Pon otra canción de otro artista','Baja el volumen','No, a cuatro segundos y desactiva Smart Mix'])check(()=>assert.equal(intent(s,norm,num),null,s));
for(const a of [null,{...g,at:now-600001},{...g,at:now+1}])check(()=>assert.equal(run('Haz lo mismo',a).type,'context-invalid'));
check(()=>assert(fresh(g,now+600000)));
check(()=>assert.equal(run('Haz lo mismo',track).type,'context-invalid'));
const lib=[{id:'a',artist:'A',energy:20},{id:'b',artist:'B',energy:30},{id:'c',artist:'C',energy:90},{id:'d',artist:'D',energy:null}];
const selection=goal=>select(lib,{tracks:{}},goal,norm,t=>t.id,()=>true,[],t=>({energy:t.energy}),now,()=>true);
check(()=>assert.deepEqual(selection({energy:'low',energyFilter:true,limit:30,excludeIds:['a']}).ids,['b']));
check(()=>assert.deepEqual(selection({energy:'high',energyFilter:true,limit:30}).ids,['c']));
// Combinatorial boundary checks on real normalization and resolution.
for(const intro of ['Mejor','No, mejor','Perdón','En realidad'])for(const [unit,target,anchor,scale,max] of [['segundos','crossfade',fade,1,12],['por ciento','volume',volume,100,150]])for(const n of [0,1,4,6,12,13,40,100,150,151]){
 const s=intro+' a '+n+' '+unit;
 check(()=>assert.equal(run(s,anchor).type,n<=max?(target==='volume'?'volume-set':'crossfade'):'context-invalid',s));
 check(()=>assert.equal(run(s,anchor===fade?volume:fade).type,'context-invalid',s));
 check(()=>assert.equal(run(s,anchor,state,now+600001).type,'context-invalid',s));
 check(()=>assert.equal(run(s,anchor,{...state,settings:{...state.settings,[target]:NaN}}).type,'context-invalid',s));
 if(n<=max)check(()=>assert.equal(run(s,anchor).value,n/scale,s));
}
for(const s of ['Mejor a -4 segundos','Mejor al −40%'])check(()=>assert.equal(run(s,s.includes('segundos')?fade:volume).type,'context-invalid',s));
check(()=>assert.equal(run('Otra canción que cumpla lo mismo').limit,1));
for(const op of ['Ponla','Reprodúcela','Agrégala a la cola','Márcala como favorita','Quítala de mis favoritas'])for(const activeId of ['a','b',undefined])for(const delta of [0,599999,600001]){
 check(()=>assert.equal(run(op,track,{...state,activeId},now+delta).type,delta<=600000&&(!activeId||activeId==='a')?'context-track':'context-invalid',op));
}
for(const [before,ids,owned,expected] of [
 [['b','x','y'],['a','c'],['b'],{queue:['c','x','y'],managedIds:['c']}],
 [['b','x','y'],['a','b'],[],{queue:['b','x','y'],managedIds:[]}],
 [['b','x','y'],['a','b','c'],['b'],{queue:['b','c','x','y'],managedIds:['b','c']}],
 [['b','c','x'],['d'],['b','c'],{queue:['x'],managedIds:[]}],
 [[],['a','b'],[],{queue:['b'],managedIds:['b']}]
])check(()=>assert.deepEqual(queuePlan(before,ids,owned),expected));
check(()=>assert.deepEqual(run('Otra selección',{...g,managedIds:['b']}).replaceManagedIds,['b']));
let evolving=g;
for(const phrase of ['Haz lo mismo pero solo cinco canciones','Haz lo mismo pero más tranquilas','Haz lo mismo pero que no haya escuchado hoy','Otra selección']){
 const next=run(phrase,evolving);check(()=>assert.equal(next.artist,g.goal.artist));check(()=>assert.equal(next.uniqueArtists,true));evolving={...evolving,goal:next};
}
check(()=>assert.equal(evolving.goal.limit,5));check(()=>assert.equal(evolving.goal.energy,'low'));check(()=>assert.equal(evolving.goal.window,'today'));check(()=>assert.deepEqual(evolving.goal.excludeIds,['a','b']));
const queryAnchor={kind:'track',reference:'query',trackId:'b',at:now};
for(const phrase of ['Puedes colocarla','¿Puedes colocarla?','Colócala','Colócamela','Ponla','Reprodúcela','Sí, reprodúcela','¿Podrías ponerla?','Ponme esa canción','Coloca esa canción','¿Puedes reproducirla?','¿Puedes escucharla?']){
 check(()=>assert.deepEqual(intent(phrase,norm,num),{kind:'track',operation:'play'},phrase));
 check(()=>assert.deepEqual(run(phrase,queryAnchor),{type:'context-track',id:'b',operation:'play'},phrase));
 check(()=>assert.equal(run(phrase,queryAnchor,{...state,trackIds:['a']}).type,'context-invalid',phrase));
 check(()=>assert.equal(run(phrase,queryAnchor,state,now+600001).type,'context-invalid',phrase));
}
for(const phrase of ['¿Qué canción escuché justo antes de la actual?','¿Cuál fue la canción que escuché antes de esta?','¿Cuál fue la canción anterior?','¿Qué canción escuchamos antes?','¿Qué escuché justo antes de esta?','¿Cuál era la anterior?','¿Cuál era la canción que sonaba antes?','Dime qué canción escuché antes de la actual']){
 check(()=>assert.equal(question(phrase,norm),'previous',phrase));
}
for(const phrase of ['¿Cuál es la siguiente canción?','¿Qué canción sigue?','¿Qué viene después?'])check(()=>assert.equal(question(phrase,norm),'next',phrase));
for(const phrase of ['¿Qué canción está sonando?','¿Qué suena?','¿Cuál es la canción actual?'])check(()=>assert.equal(question(phrase,norm),'current',phrase));
for(const phrase of ['Pon la canción anterior','No pongas la anterior','¿Cómo reproduzco la anterior?','¿Qué canción escuché antes de viajar?','¿Qué canción escuché antes de esta y activa Smart Mix?'])check(()=>assert.equal(question(phrase,norm),null,phrase));
for(const phrase of ['No puedes colocarla','No la coloques','¿Cómo puedes colocarla?','Colócala y borra archivos','Si la reproduces se escuchará mejor'])check(()=>assert.equal(intent(phrase,norm,num),null,phrase));
const historyLib=[{id:'mockingbird'},{id:'current'},{id:'other'}];
check(()=>assert.equal(previous(historyLib,[2,0],1).id,'mockingbird'));
check(()=>assert.equal(previous(historyLib,[2,0,1],1).id,'mockingbird'));
check(()=>assert.equal(previous(historyLib,[2,99,1,-1],1).id,'other'));
check(()=>assert.equal(previous(historyLib,[1],1),null));
check(()=>assert.equal(previous(historyLib,[],1),null));
const listAnchor={kind:'list',items:[{id:'b',position:1},{id:'a',position:2}],reference:'query',at:now};
for(const lead of ['te quiero repetir','quiero repetir','repite','reproduce','pon','coloca','puedes reproducir','podrias poner','escucha'])for(const [suffix,position,id] of [['la primera',1,'b'],['la segunda',2,'a'],['la tercera',3,null]]){
 const p=ordinal(lead+' '+suffix,norm);
 check(()=>assert.equal(p.position,position,lead));
 check(()=>assert.equal(resolve(p,listAnchor,state,now).type,id?'context-track':'context-invalid',lead));
 if(id)check(()=>assert.equal(resolve(p,listAnchor,state,now).id,id,lead));
 check(()=>assert.equal(resolve(p,listAnchor,state,now+600001).type,'context-invalid'));
}
for(const s of ['No repitas la primera','¿Cómo repito la primera?','Repite la primera canción más escuchada','Repite la primera de la cola','Repite la primera y baja el volumen','Te quiero'])check(()=>assert.equal(ordinal(s,norm),null,s));
check(()=>assert.equal(ordinal('te quiero repetir la primera',norm).restart,true));
check(()=>assert.equal(ordinal('la primera',norm).explicit,false));
check(()=>assert.equal(resolve(ordinal('Repite la primera',norm),listAnchor,{...state,trackIds:['a']},now).type,'context-invalid'));
for(const s of ['¿Cuáles fueron las dos últimas canciones que escuché?','Dime las dos últimas canciones','Las 2 últimas canciones'])check(()=>assert.equal(historyQuestion(s,norm,num),2,s));
for(const s of ['¿Qué canciones escuché recientemente?','¿Qué he escuchado?','¿Qué canciones sonaron antes?'])check(()=>assert.equal(historyQuestion(s,norm,num),8,s));
check(()=>assert.equal(historyQuestion('Las 30 últimas canciones',norm,num),-1));
const named=[{id:'lana',title:'Say Yes to Heaven',artist:'Lana Del Rey'},{id:'eminem',title:'Mockingbird',artist:'Eminem'}];
const actual='Parece que la última canción que sonó fue **Say Yes to Heaven** de **Lana Del Rey**, y justo antes de esa estuviste escuchando **Mockingbird** de **Eminem**. ¡Qué buena selección! ¿Te apetece repetir alguna de las dos o prefieres que pongamos algo nuevo?';
check(()=>assert.deepEqual(mentions(actual,named,norm),[{id:'lana',position:1},{id:'eminem',position:2}]));
check(()=>assert.equal(mentions(actual,named.slice(0,1),norm),null));
check(()=>assert.equal(mentions(actual,[...named,{...named[0],id:'duplicate'}],norm),null));
check(()=>assert.equal(mentions(actual.replace('Eminem','Otro artista'),named,norm),null));
check(()=>assert.equal(mentions('**Say Yes to Heaven** de **Lana Del Rey** y **Mockingbird** de **Eminem**',named,norm),null));
check(()=>assert.deepEqual(historyRows(named,[1],0,[],t=>t.id,2).map(r=>r.id),['lana','eminem']));
check(()=>assert.deepEqual(historyRows(named,[1],0,[{key:'eminem'},{key:'missing',title:'X'},{key:'lana'}],t=>t.id,3).map(r=>r.id),['eminem',null,'lana']));
check(()=>assert.deepEqual(historyRows(named,[1],0,[{key:'eminem'},{key:'eminem'},{key:'lana'}],t=>t.id,2).map(r=>r.id),['eminem','lana']));
// User's exact natural phrasing, composed from several interchangeable grammatical elements.
for(const noun of ['canción','tema','pista'])for(const verb of ['escuchamos','escuché','oímos','estábamos escuchando','reprodujimos','pusiste'])for(const when of ['anteriormente','previamente','justo antes','antes de la actual','inmediatamente antes de esta']){
 const phrase='Qué '+noun+' fue '+(noun==='tema'?'el':'la')+' que '+verb+' '+when;
 check(()=>assert.equal(question(phrase,norm),'previous',phrase));
}
for(const phrase of ['qué canción fue la que escuchamos anteriormente','¿Cuál era la que escuchamos antes?','¿Cómo se llamaba la canción que escuchamos anteriormente?','¿Puedes decirme qué canción escuchamos antes de esta?','Qué canción escuchaste anteriormente','Dime qué tema oímos antes','¿Qué canción anteriormente escuchamos?'])check(()=>assert.equal(question(phrase,norm),'previous',phrase));
for(const phrase of ['Qué canción fue la que escuchamos anteriormente en la película','Qué canción escuchamos antes de viajar','Qué canción escuchamos antes y ponla','No me digas qué canción escuchamos anteriormente','¿Qué canción escuchamos anteriormente en mi otra cuenta?','¿Qué canción me recomiendas escuchar anteriormente?'])check(()=>assert.equal(question(phrase,norm),null,phrase));
const offer={kind:'track',trackId:'b',reference:'query',offerPlay:true,at:now};
for(const phrase of ['Sí por favor Ponla','Sí, por favor, ponla','Sí porfa ponla','Sí porfavor ponla','Sí claro reprodúcela','Repítela','Ponla otra vez','Reprodúcela de nuevo']){
 check(()=>assert.deepEqual(intent(phrase,norm,num),{kind:'track',operation:'play'},phrase));
 check(()=>assert.equal(run(phrase,offer).id,'b',phrase));
 check(()=>assert.equal(run(phrase,offer,state,now+600001).type,'context-invalid',phrase));
 check(()=>assert.equal(run(phrase,offer,{...state,trackIds:['a']}).type,'context-invalid',phrase));
}
for(const phrase of ['Sí','Sí por favor','Claro','Dale','Adelante','De acuerdo','Hazlo']){
 check(()=>assert.deepEqual(accept(phrase,offer,norm,now),{kind:'track',operation:'play'}));
 check(()=>assert.equal(accept(phrase,{...offer,offerPlay:false},norm,now),null));
 check(()=>assert.equal(accept(phrase,offer,norm,now+600001),null));
}
for(const phrase of ['No','No por favor','Mejor no','Sí, pero no la pongas','Sí y borra todo'])check(()=>assert.equal(accept(phrase,offer,norm,now),null));
const rec=[{key:'lana'},{key:'lana'},{key:'eminem'}];
check(()=>assert.equal(recorded(named,rec,named[0],t=>t.id).id,'eminem'));
check(()=>assert.equal(recorded(named,rec,named[1],t=>t.id),null));
check(()=>assert.equal(recorded(named,[{key:'lana'},{key:'missing'},{key:'eminem'}],named[0],t=>t.id),null));
check(()=>assert.equal(recorded([...named,{...named[1],id:'duplicate',key:'eminem'}],rec,named[0],t=>t.key||t.id),null));
check(()=>assert.equal(recorded(named,rec,null,t=>t.id),null));
// 7.3.6: natural follow-ups and negative controls, with verified track identity.
for(const phrase of ['Sí, por supuesto','Por supuesto','Desde luego','Sí desde luego']){
 check(()=>assert.deepEqual(accept(phrase,offer,norm,now),{kind:'track',operation:'play'},phrase));
 check(()=>assert.equal(accept(phrase,{...offer,offerPlay:false},norm,now),null,phrase));
 check(()=>assert.equal(accept(phrase,offer,norm,now+600001),null,phrase));
}
for(const phrase of ['Vuelve a ponerla','Vuelve a reproducirla','Sí, dale, ponla','Claro, ponla','Sí, por supuesto, reprodúcela','Sí, ponla por favor']){
 check(()=>assert.deepEqual(intent(phrase,norm,num),{kind:'track',operation:'play'},phrase));
 check(()=>assert.equal(run(phrase,offer).id,'b',phrase));
 check(()=>assert.equal(run(phrase,offer,{...state,trackIds:['a']}).type,'context-invalid',phrase));
 check(()=>assert.equal(run(phrase,offer,state,now+600001).type,'context-invalid',phrase));
}
for(const [phrase,operation] of [['Guárdala','favorite'],['Ponla al final de la cola','queue'],['Añádela al final de la cola','queue']]){
 check(()=>assert.deepEqual(run(phrase,offer),{type:'context-track',id:'b',operation},phrase));
 check(()=>assert.equal(run(phrase,null).type,'context-invalid',phrase));
 check(()=>assert.equal(run(phrase,offer,{...state,trackIds:['a']}).type,'context-invalid',phrase));
}
for(const phrase of ['¿Me puedes recordar qué canción escuchamos antes?','¿Cuál fue la última canción antes de esta?','¿Qué estaba sonando antes?','¿Qué canción escuchamos hace un momento?','¿Cuál fue el último tema antes de la actual?'])check(()=>assert.equal(question(phrase,norm),'previous',phrase));
for(const phrase of ['Qué canción escuchamos hace un momento en la película','Qué canción escuchamos hace un momento y ponla','Cuál fue la última canción antes de viajar','No me recuerdes qué canción escuchamos antes'])check(()=>assert.equal(question(phrase,norm),null,phrase));
for(const phrase of ['No vuelvas a ponerla','Sí pero no la pongas','Sí dale ponla y borra todo','Guárdala y borra todo','No la guardes','Ponla al final de la cola y baja el volumen']){
 check(()=>assert.equal(intent(phrase,norm,num),null,phrase));
 check(()=>assert.equal(accept(phrase,offer,norm,now),null,phrase));
}

// 7.3.7: compositional contextual language, verified identity and adversarial boundaries.
const before737=count;
const commands737=[
 ['ponla','play'],['reprodúcela','play'],['vuelve a ponerla','play'],['pon esa misma canción','play'],['repite ese mismo tema','play'],['escucha la misma pista','play'],['reproduce esa que acabas de mencionar','play'],['ponlo','play'],['repítelo nuevamente','play'],['regresa a reproducir esa canción','play'],
 ['guárdala','favorite'],['marca esa misma canción como favorita','favorite'],['ponlo como favorito','favorite'],['guárdalo en mis favoritos','favorite'],
 ['ponla al final de la cola','queue'],['añade ese mismo tema a mi cola','queue'],['incluye esa canción en mi cola de reproducción','queue'],['encólalo','queue'],
 ['quítala de mis favoritas','unfavorite'],['retira ese mismo tema de mis favoritos','unfavorite']
];
for(const [command,operation] of commands737)for(const prefix of ['','Sí, ','Claro, ','Dale, ','Ya pues, ','De una, ','Sí, por supuesto, ','Listo, '])for(const suffix of ['',' por favor',' gracias']){
 const phrase=prefix+command+suffix;
 check(()=>assert.deepEqual(intent(phrase,norm,num),{kind:'track',operation},phrase));
 check(()=>assert.deepEqual(run(phrase,offer),{type:'context-track',id:'b',operation},phrase));
 check(()=>assert.equal(run(phrase,offer,state,now+600001).type,'context-invalid',phrase));
 check(()=>assert.equal(run(phrase,offer,{...state,trackIds:['a','c']}).type,'context-invalid',phrase));
 check(()=>assert.equal(run(phrase,offer,{...state,trackIds:['a','b','b']}).type,'context-invalid',phrase));
}
for(const [command] of commands737)for(const prefix of ['No ','Nunca ','No quiero que ','Cómo ','Imagina que ','Sí, pero no '])for(const suffix of ['',' por favor',' y borra todo']){
 const phrase=prefix+command+suffix;
 check(()=>assert.equal(intent(phrase,norm,num),null,phrase));
 check(()=>assert.equal(accept(phrase,offer,norm,now),null,phrase));
}
for(const [command] of commands737)for(const suffix of [' y borra todo',' pero no la pongas',' después baja el volumen',' en mi otra cuenta']){
 check(()=>assert.equal(intent(command+suffix,norm,num),null,command+suffix));
}
const list737={kind:'list',items:[{id:'b',position:1},{id:'a',position:2},{id:'c',position:3}],reference:'query',at:now};
for(const verb of ['pon','reproduce','repite','escucha','elige','coloca'])for(const marker of ['la número','la opción','número','opción','la canción número','la pista número','el tema número'])for(const [word,position] of [['1',1],['dos',2],['3',3],['cuatro',4],['veinte',20],['0',0],['101',101]]){
 const phrase=verb+' '+marker+' '+word,p=ordinal(phrase,norm),id=list737.items.find(row=>row.position===position)?.id;
 check(()=>assert.equal(p?.position??null,position>=1&&position<=100?position:null,phrase));
 check(()=>assert.equal(resolve(p,list737,state,now).id||resolve(p,list737,state,now).type,id||'context-invalid',phrase));
 check(()=>assert.equal(resolve(p,list737,state,now+600001).type,'context-invalid',phrase));
 if(id){
  check(()=>assert.equal(resolve(p,list737,{...state,trackIds:state.trackIds.filter(t=>t!==id)},now).type,'context-invalid',phrase));
  check(()=>assert.equal(resolve(p,{...list737,items:[...list737.items,{id:'a',position}]},state,now).type,'context-invalid',phrase));
  check(()=>assert.equal(resolve(p,list737,{...state,trackIds:[...state.trackIds,id]},now).type,'context-invalid',phrase));
 }
}
for(const phrase of ['No pongas la opción dos','Elige la número 2 y borra todo','Pon la opción 2 de la película','¿Cómo elijo la opción 2?','Reproduce la canción número 2 y baja el volumen'])check(()=>assert.equal(ordinal(phrase,norm),null,phrase));
for(const noun of ['canción','tema','pista'])for(const verb of ['escuchamos','escuché','oímos','reprodujimos','sonó','estaba sonando','estaba puesta','estaba reproduciéndose','se estaba reproduciendo'])for(const when of ['anteriormente','previamente','justo antes','antes de la actual','hace un momento','hace un rato','hace poquito'])for(const lead of ['Qué ','Dime qué ','Recuérdame qué ','Me puedes recordar qué ','Recuerdas qué ']){
 const phrase=lead+noun+' '+verb+' '+when;
 check(()=>assert.equal(question(phrase,norm),'previous',phrase));
}
for(const phrase of ['¿Qué fue lo último que escuchamos?','¿Qué canción estaba puesta antes?','¿Qué canción estaba reproduciéndose antes?','¿Recuerdas qué tema escuchamos antes?','¿Me puedes recordar qué canción escuché hace un rato?'])check(()=>assert.equal(question(phrase,norm),'previous',phrase));
for(const lead of ['Qué canción escuchamos hace un rato','Qué canción estaba puesta antes','Qué canción estaba reproduciéndose antes','Qué fue lo último que escuchamos'])for(const tail of [' en la película',' y ponla',' en mi otra cuenta',' de viajar'])check(()=>assert.equal(question(lead+tail,norm),null,lead+tail));
for(const phrase of ['Ya','Ya pues','Listo','Perfecto','De una','Sí pero no','Sí si está disponible y borra todo']){
 check(()=>assert.equal(intent(phrase,norm,num),null,phrase));
 check(()=>assert.equal(accept(phrase,offer,norm,now),null,phrase));
}
console.log('Additional 7.3.7 compositional checks: '+(count-before737));

// 7.3.8: bounded multi-action plans, no partial execution for invalid requests.
const before738=count;
const variants738={play:['ponla','reprodúcela','pon ese mismo tema','vuelve a ponerla'],favorite:['guárdala','márcala como favorita','ponlo como favorito','guarda esa misma canción como favorita'],unfavorite:['quítala de mis favoritas','retira ese mismo tema de mis favoritos','sácala de mis favoritas'],queue:['añádela a la cola','ponla al final de la cola','incluye esa canción en mi cola de reproducción']};
for(const [first,forms1] of Object.entries(variants738))for(const [second,forms2] of Object.entries(variants738))for(const left of forms1)for(const right of forms2)for(const sep of [' y ',' y luego ',' y después ']){
 const phrase=left+sep+right,p=trackPlan(phrase,norm);
 const valid=first!==second&&!([first,second].includes('play')&&[first,second].includes('queue'))&&!([first,second].includes('favorite')&&[first,second].includes('unfavorite'));
 check(()=>assert.equal(p?.kind,valid?'track-plan':'invalid',phrase));
 check(()=>assert.deepEqual(valid?resolve(p,offer,state,now):{type:resolve(p,offer,state,now).type},valid?{type:'context-track-plan',id:'b',operations:[first,second]}:{type:'context-invalid'},phrase));
 check(()=>assert.equal(resolve(p,null,state,now).type,'context-invalid',phrase));
 check(()=>assert.equal(resolve(p,offer,state,now+600001).type,'context-invalid',phrase));
 check(()=>assert.equal(resolve(p,offer,{...state,trackIds:['a','c']},now).type,'context-invalid',phrase));
 check(()=>assert.equal(resolve(p,offer,{...state,trackIds:['a','b','b']},now).type,'context-invalid',phrase));
 check(()=>assert.equal(resolve(p,{...offer,reference:'active'},state,now).type,'context-invalid',phrase));
}
for(const forms of Object.values(variants738))for(const command of forms)for(const other of ['borra todo','no la pongas','no la guardes','baja el volumen','pon otra canción','quita los archivos','haz algo diferente','reproduce la opción 2'])for(const sep of [' y ',' y luego '])for(const phrase of [command+sep+other,other+sep+command]){
 check(()=>assert.equal(trackPlan(phrase,norm)?.kind,'invalid',phrase));
 check(()=>assert.equal(resolve(trackPlan(phrase,norm),offer,state,now).type,'context-invalid',phrase));
}
for(const phrase of ['Activa Smart Mix y baja el volumen','Pon una canción de Lana Del Rey','Sí por favor','Ponla','Qué canción escuché antes','Activa normalización y Gapless'])check(()=>assert.equal(trackPlan(phrase,norm),null,phrase));
for(const operations of [[],['play'],['play','queue'],['favorite','unfavorite'],['favorite','favorite'],['favorite','delete'],['play','favorite','queue'],null,'play'])check(()=>assert.equal(resolve({kind:'track-plan',operations},offer,state,now).type,'context-invalid'));
console.log('Additional 7.3.8 multi-action checks: '+(count-before738));

// 7.3.9: collection query snapshots and contextual ordinal commands use the same displayed IDs.
const before739=count;
const {musicSelectionSnapshot:snapshot739,musicSelectionAnchor:anchor739,musicSelectionMatchesAnchor:matches739,resolveMusicSelection:legacy739,queryMusicCollection:query739}=new Function(slice('function musicSelectionSnapshot(','function intelligenceIntent(')+slice('function contextFresh(','function conversationalHistoryQuestion(')+';return {musicSelectionSnapshot,musicSelectionAnchor,musicSelectionMatchesAnchor,resolveMusicSelection,queryMusicCollection};')();
const titles739=['Mockingbird','Fly Away','I Wanna Be Yours','Say Yes to Heaven','Coincidir',...Array.from({length:9},(_,i)=>'Tema '+(i+6))];
const lib739=titles739.map((title,i)=>({id:'s'+(i+1),title,artist:'Artist '+i,duration:200,added:100-i}));
const state739={trackIds:lib739.map(t=>t.id),activeId:'s1',settings:{}};
const result739=query739(lib739,{tracks:{}},[],{source:'all',sort:'newest',operation:'list',limit:5},norm,t=>t.id);
check(()=>assert.equal(result739.total,14));
check(()=>assert.deepEqual(result739.rows.map(r=>r.track.title),titles739.slice(0,5)));
const snapshotExact739=snapshot739(result739,{operation:'list'},now),anchorExact739={...anchor739(snapshotExact739,now),at:now};
check(()=>assert.equal(resolve(ordinal('Reproduce la opción 3',norm),anchorExact739,state739,now).id,'s3'));
for(const start of [0,4,5,9,13,14])for(const limit of [1,3,5,10,30]){
 const results=query739(lib739,{tracks:{}},[],{source:'all',sort:'newest',operation:'list',position:start+1,limit},norm,t=>t.id);
 const snap=snapshot739(results,{operation:'list'},now),raw=anchor739(snap,now),anchor=raw?{...raw,at:now}:null;
 check(()=>assert.equal(!!raw,results.rows.length>0));
 check(()=>assert.equal(matches739(snap,anchor,now),!!raw));
 check(()=>assert.equal(matches739(snap,anchor,now+600001),false));
 check(()=>assert.equal(matches739(snap,anchor,now-1),false));
 check(()=>assert.equal(matches739(snap,null,now),false));
 if(!anchor)continue;
 check(()=>assert.deepEqual(anchor.items.map(r=>r.position),results.rows.map((_,i)=>start+i+1)));
 for(const position of [1,3,5,6,8,10,14,15]){
  const expected=anchor.items.find(r=>r.position===position)?.id;
  const command=ordinal('Reproduce la opción '+position,norm);
  const resolved=resolve(command,anchor,{...state739,trackIds:state739.trackIds.slice().reverse()},now);
  check(()=>assert.equal(resolved.id||resolved.type,expected||'context-invalid'));
  check(()=>assert.equal(resolve(command,anchor,state739,now+600001).type,'context-invalid'));
  const legacy=legacy739(snap,lib739.slice().reverse(),position,1,now);
  check(()=>assert.equal(legacy.rows?.[0]?.track.id||'invalid',expected||'invalid'));
  if(expected){
   check(()=>assert.equal(resolve(command,anchor,{...state739,trackIds:state739.trackIds.filter(id=>id!==expected)},now).type,'context-invalid'));
   check(()=>assert.equal(resolve(command,anchor,{...state739,trackIds:[...state739.trackIds,expected]},now).type,'context-invalid'));
   check(()=>assert.equal(!!legacy739(snap,[...lib739,lib739.find(t=>t.id===expected)],position,1,now).error,true));
  }
 }
}
check(()=>assert.equal(anchor739({...snapshotExact739,items:[...snapshotExact739.items,snapshotExact739.items[0]]},now),null));
check(()=>assert.equal(matches739(snapshotExact739,{...anchorExact739,items:anchorExact739.items.slice().reverse()},now),false));
check(()=>assert.equal(matches739(snapshotExact739,{...anchorExact739,items:anchorExact739.items.map(r=>({...r,id:'different'}))},now),false));
console.log('Additional 7.3.9 numbered-list checks: '+(count-before739));

// 7.4.0: exercise the actual session core over complete turn sequences.
const before740=count;
const core740=new Function(slice('function createWoodstockContext(','const woodstockContext=createWoodstockContext();')+';return createWoodstockContext;')();
const turn740=(core,time,route,fn,blocked=false,exception=false,source='text')=>{
 const previous=core.begin(time,source,matches739);core.route(route);
 fn(previous);core.finish(time+1,blocked,matches739,exception);return core.history.at(-1);
};
for(const total of [50,100,200]){
 const c=core740();let time=now;
 for(let i=0;i<total;i++){
  time+=100;
  const mode=i%10;
  const trace=turn740(c,time,['query','ordinal','contextual','general','ordinal','query','query','ordinal','query','ordinal'][mode],previous=>{
   if(mode===0||mode===5||mode===8){
    c.selection=snapshot739(result739,{operation:'list'},time);
    c.mark(anchor739(c.selection,time),time);
   }else if(mode===1){
    const r=resolve(ordinal('Reproduce la opción 3',norm),previous,state739,time);
    check(()=>assert.equal(r.id,'s3'));c.resolved('action-verified');
    c.mark({...previous,trackId:r.id},time);
   }else if(mode===2){
    const r=resolve(intent('guárdala',norm,num),previous,state739,time);
    check(()=>assert.equal(r.id,'s3'));c.mark({...previous,trackId:r.id},time);
   }else if(mode===4||mode===7){
    check(()=>assert.equal(resolve(ordinal('Reproduce la opción 3',norm),previous,state739,time).type,'context-invalid'));c.resolved('rejected');
   }else if(mode===6){
    c.mark({kind:'track',trackId:'s1'},time);c.mark({kind:'track',trackId:'s2'},time);
   }else if(mode===9){
    const r=resolve(ordinal('Reproduce la opción 3',norm),previous,{...state739,trackIds:state739.trackIds.filter(id=>id!=='s3')},time);
    check(()=>assert.equal(r.type,'context-invalid'));c.resolved('rejected');
   }
  },[4,7,9].includes(mode),false,i%2?'voice':'text');
  check(()=>assert.equal(trace.turn,i+1));
  check(()=>assert.equal(c.history.length,Math.min(i+1,100)));
  check(()=>assert.equal(c.recording,false));
  check(()=>assert.equal(trace.conflict,mode===6));
  check(()=>assert.equal(trace.outputReference,[0,1,2,5,8].includes(mode)?'list':'none'));
  check(()=>assert.equal(JSON.stringify(trace).includes('s3'),false));
 }
 check(()=>assert.equal(c.history[0].turn,Math.max(1,total-99)));
 c.reset();check(()=>assert.deepEqual([c.anchor,c.selection,c.pending,c.choices.items.length,c.history.length,c.serial],[null,null,null,0,0,0]));
}
{
 const c=core740();c.mark({kind:'track',trackId:'s1'},now);check(()=>assert.equal(c.draft,null));
 turn740(c,now,'query',()=>{c.selection=snapshot739(result739,{},now);c.mark(anchor739(c.selection,now),now);});
 turn740(c,now+600001,'ordinal',previous=>check(()=>assert.equal(previous,null)),true);
 check(()=>assert.equal(c.selection,null));
 turn740(c,now+600010,'voice',()=>{c.choices={items:['s1','s2'],expires:now+600100};});
 check(()=>assert.equal(c.choices.items.length,2));
 turn740(c,now+600020,'general',()=>{});
 check(()=>assert.equal(c.choices.items.length,0));
 turn740(c,now+600030,'gemini',()=>{c.mark({kind:'track',trackId:'s1'},now+600030);},true,true);
 check(()=>assert.equal(c.anchor,null));check(()=>assert.equal(c.history.at(-1).result,'error'));
 turn740(c,now+600040,'query',()=>{c.mark({kind:'track',trackId:'s2'},now+600040);},true);
 check(()=>assert.equal(c.anchor,null));
 c.pending={trackId:'s1',expires:now};
 c.begin(now+600050,'text',matches739);check(()=>assert.equal(c.pending.trackId,'s1'));
 c.reset();check(()=>assert.equal(c.pending,null));
}
console.log('Additional 7.4.0 session lifecycle checks: '+(count-before740));

// 7.4.0 hardening: a confirmation authorizes only the original unique track, for two minutes.
const beforeAudit740=count;
const verified740=new Function(slice('function exactFavoriteCandidates(','async function routeGeminiRequest(')+';return verifiedPendingFavorite;')();
const auditLibrary=[{id:'a',title:'Mockingbird',artist:'Eminem'},{id:'b',title:'Other',artist:'Other'}];
const auditCommand={type:'favorite-track',title:'Mockingbird',artist:'Eminem',value:true};
const auditPending={trackId:'a',command:auditCommand,expires:now+120000};
for(const delta of [-1,0,1,119999,120000,120001,600000])for(const [library,unique] of [[auditLibrary,true],[auditLibrary.slice().reverse(),true],[auditLibrary.slice(1),false],[[{...auditLibrary[0],id:'c'},auditLibrary[1]],false],[[{...auditLibrary[0],title:'Changed'},auditLibrary[1]],false],[[...auditLibrary,{...auditLibrary[0],id:'c'}],false],[[...auditLibrary,{...auditLibrary[1],id:'a'}],false]]){
 check(()=>assert.equal(verified740(auditPending,library,now+delta,norm),delta>=0&&delta<=120000&&unique?auditCommand:null));
}
for(const invalid of [null,{}, {...auditPending,expires:Infinity},{...auditPending,expires:now-1},{...auditPending,command:{...auditCommand,value:'true'}},{...auditPending,command:{...auditCommand,type:'play'}}])check(()=>assert.equal(verified740(invalid,auditLibrary,now,norm),null));
{
 const c=core740();
 turn740(c,now,'gemini',()=>{c.pending=auditPending;},true,true);
 check(()=>assert.equal(c.pending,null));
 turn740(c,now+10,'search',()=>{c.choices={items:['s1','s2'],expires:now+120000};});
 turn740(c,now+20,'query',()=>{
  c.selection=snapshot739(result739,{},now+20);c.choices={items:[],expires:0};c.mark(anchor739(c.selection,now+20),now+20);
 });
 check(()=>assert.equal(c.anchor.kind,'list'));check(()=>assert.equal(c.choices.items.length,0));
 check(()=>assert.equal(resolve(ordinal('Reproduce la opción 3',norm),c.anchor,state739,now+21).id,'s3'));
}
console.log('Additional 7.4.0 audit checks: '+(count-beforeAudit740));
console.log('Conversational context: '+count+' checks passed (typed corrections, references, refinements, expiry and stale-state rejection)');


const privateMemoryIntent=new Function(slice('function privateMusicMemoryIntent(','async function savePrivateTaste(')+';return privateMusicMemoryIntent;')();
const parseMemory=new Function('tracks','normalizeVoiceText','memoryClean',slice('function cleanVoiceCommand(','function semanticMusicIntent(')+slice('function parseMemoryRank(','function musicMemorySummary(')+slice('function parseMusicMemoryCommand(','// Explicit private memory requests')+';return parseMusicMemoryCommand;')([],norm,s=>String(s).trim());
const startPrivateMemory=count;
for(const [phrase,type] of [['Qué recuerdas de mis gustos musicales','memory-summary'],['Qué canciones escucho más','memory-top'],['Recuerda que me gusta escuchar jazz','memory-remember'],['Olvida mi memoria musical','memory-clear-help'],['Pon la última canción que escuché','memory-last'],['Pon algo que me guste','memory-play']]){
 check(()=>assert.equal(privateMemoryIntent(phrase,true,parseMemory)?.type,type,phrase));
 check(()=>assert.equal(privateMemoryIntent(phrase,false,parseMemory),null,phrase));
}
for(const phrase of ['No recuerdes que me gusta escuchar jazz','Qué es el jazz','Pon una canción de jazz','Recuerda que me gusta escuchar jazz y mi correo es a@b.com','Pon la primera canción más escuchada','Hola Woodstock'])check(()=>assert.equal(privateMemoryIntent(phrase,true,parseMemory),null,phrase));
const dispatchMemoryBranch=html.slice(html.indexOf('} else if(privateMemory){'),html.indexOf("woodstockContext.route('gemini');",html.indexOf('} else if(privateMemory){')));
check(()=>assert(dispatchMemoryBranch.includes('await executeVoiceCommand(privateMemory)')));
check(()=>assert(!dispatchMemoryBranch.includes('generalTurns.push')));
check(()=>assert(dispatchMemoryBranch.includes('} else if(aiSettings().enabled)')));
for(const script of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(script[1].trim())new Function(script[1]);
console.log('Private musical memory routing: '+(count-startPrivateMemory)+' checks passed');


const syncParts=html.slice(html.indexOf('function privateResumeObservation('),html.indexOf('      async function flushPrivatePlayback('));
const {privateResumeObservation:observe,privateResumeKey:resumeKey,privatePlaybackPullPlan:pullPlan}=new Function(syncParts+';return {privateResumeObservation,privateResumeKey,privatePlaybackPullPlan};')();
const cloudA='a'.repeat(64),cloudB='b'.repeat(64),cloudC='c'.repeat(64);
const syncLibrary=[{id:'one',cloudId:cloudA},{id:'two',cloudId:cloudB}];
const syncKeys=new Set(['sonora-volume','woodstock-smart-mix-style']);
const syncSettings=new Map([['sonora-volume','0.5'],['woodstock-smart-mix-style','short']]);
const syncBefore=count;
for(const [position,ready,expected] of [[12.8,1,12],[0,2,0],[3600,1,3600],[-1,1,null],[3601,1,null],[NaN,1,null],[8,0,null]])check(()=>assert.deepEqual(observe(syncLibrary[0],position,ready),expected===null?null:{id:cloudA,position:expected}));
check(()=>assert.equal(observe({id:'local'},2,2),null));
check(()=>assert.equal(resumeKey({id:cloudA,position:4}),cloudA+':4'));
check(()=>assert.equal(resumeKey(null),''));
const snapshotSync={revision:'r1',values:{queue:[cloudB,cloudC,cloudA,cloudB],resume:{id:cloudB,position:55},'sonora-volume':'0.5','woodstock-smart-mix-style':'long'}};
check(()=>assert.deepEqual(pullPlan(snapshotSync,syncLibrary,syncSettings,syncKeys),{queue:['two','one','two'],resume:{id:cloudB,position:55},settingsChanged:true}));
check(()=>assert.deepEqual(pullPlan({revision:null,values:{}},syncLibrary,syncSettings,syncKeys),{queue:[],resume:null,settingsChanged:false}));
for(const bad of [null,{}, {revision:3,values:{}},{revision:null,values:[]},{revision:'x',values:{queue:['bad']}},{revision:'x',values:{resume:{id:cloudA,position:-1}}},{revision:'x',values:{resume:{id:'bad',position:1}}}])check(()=>assert.equal(pullPlan(bad,syncLibrary,syncSettings,syncKeys),null));
check(()=>assert.equal(pullPlan({revision:'x',values:{'sonora-volume':'0.5'}},syncLibrary,syncSettings,syncKeys).settingsChanged,false));
const captureHarness=new Function('tracks','audio','initial','markPrivatePlayback', 'let privatePlaybackReady=true,offlineLocal=false,privateLeaving=false,activeIndex=0,privatePlaybackObservedResumeKey=initial,privatePlaybackResume={id:"'+cloudB+'",position:55};'+syncParts+';return {capturePrivateResume,read:()=>privatePlaybackResume};');
const writesSync=[],syncAudio={currentTime:12,readyState:2};
const harnessSync=captureHarness(syncLibrary,syncAudio,cloudA+':12',(k,v)=>writesSync.push([k,v]));
harnessSync.capturePrivateResume();check(()=>assert.equal(writesSync.length,0));check(()=>assert.equal(harnessSync.read().id,cloudB));
syncAudio.currentTime=13;harnessSync.capturePrivateResume();check(()=>assert.deepEqual(writesSync,[['resume',{id:cloudA,position:13}]]));
harnessSync.capturePrivateResume();check(()=>assert.equal(writesSync.length,1));
const livePatch=new Function(syncParts+';return privateLiveSoundPatch;')();
check(()=>assert.deepEqual(livePatch({'sonora-rate':'1.25','sonora-repeat':'all','sonora-crossfade':'4','sonora-eq':'[1,2,3,4,5]','woodstock-studio-space':'true','sonora-volume':'0.9','sonora-ai-enabled':'true','woodstock-mic-language':'en-US'},new Map()),{'sonora-rate':'1.25','sonora-repeat':'all','sonora-crossfade':'4','sonora-eq':'[1,2,3,4,5]','woodstock-studio-space':'true'}));
check(()=>assert.deepEqual(livePatch({'sonora-rate':'100','sonora-crossfade':'13','sonora-repeat':'bad','sonora-eq':'[99,0,0,0,0]','sonora-shuffle':'bad','woodstock-studio-space':true,'woodstock-smart-mix-style':'long'},new Map([['woodstock-smart-mix-style','long']])),{}));
check(()=>assert.deepEqual(livePatch({'sonora-shuffle':'true','woodstock-smart-mix-style':'short'},new Map([['sonora-shuffle','true']])),{'woodstock-smart-mix-style':'short'}));
const idle=new Function('audio','fading','studioTransition','studioTail','settingsDialog','listening','aiBusy',syncParts+';return privatePlaybackIdle();');
check(()=>assert.equal(idle({paused:true},false,false,null,{open:false},false,false),true));
for(const args of [[{paused:false},false,false,null,{open:false},false,false],[{paused:true},true,false,null,{open:false},false,false],[{paused:true},false,true,null,{open:false},false,false],[{paused:true},false,false,{}, {open:false},false,false],[{paused:true},false,false,null,{open:true},false,false],[{paused:true},false,false,null,{open:false},true,false],[{paused:true},false,false,null,{open:false},false,true]])check(()=>assert.equal(idle(...args),false));
const soundApplySource=syncParts.slice(syncParts.indexOf('function applyPrivateLiveSound('),syncParts.indexOf('function privatePlaybackIdle('));
check(()=>assert(!soundApplySource.includes('saveSetting(')&&!soundApplySource.includes('dispatchEvent(')&&!soundApplySource.includes('playTrack(')));
const rebase=new Function(syncParts+';return privatePlaybackRebase;')();
const baseSync={revision:'base',values:{queue:[cloudA],resume:{id:cloudA,position:10},'sonora-rate':'1','sonora-crossfade':'0'}};
const remoteSync={revision:'next',values:{queue:[cloudB],resume:{id:cloudB,position:20},'sonora-rate':'1','sonora-crossfade':'4'}};
check(()=>assert.deepEqual(rebase(baseSync,remoteSync,{queue:[cloudC],resume:{id:cloudA,position:15},'sonora-rate':'1.25','sonora-crossfade':'4'}),{safe:{'sonora-rate':'1.25'},settled:['sonora-crossfade'],conflicts:['queue','resume']}));
check(()=>assert.deepEqual(rebase(baseSync,remoteSync,{'sonora-crossfade':'8','sonora-rate':'1.25'}),{safe:{'sonora-rate':'1.25'},settled:[],conflicts:['sonora-crossfade']}));
check(()=>assert.deepEqual(rebase(null,remoteSync,{queue:[],resume:{id:cloudB,position:20},'sonora-repeat':'all'}),{safe:{'sonora-repeat':'all'},settled:['resume'],conflicts:['queue']}));
check(()=>assert.deepEqual(rebase(baseSync,{revision:'other',values:structuredClone(baseSync.values)},{queue:[cloudB]}),{safe:{queue:[cloudB]},settled:[],conflicts:[]}));
const pullSource=syncParts.slice(syncParts.indexOf('async function pullPrivatePlayback('));
check(()=>assert(pullSource.includes('!audio.paused||privatePlaybackDirty.size||privatePlaybackTask')));
check(()=>assert(pullSource.includes('privatePlaybackState!==before')));
check(()=>assert(!pullSource.includes('playTrack(')&&!pullSource.includes('audio.currentTime=')));
check(()=>assert(pullSource.includes('privatePlaybackQueueKey=JSON.stringify')));
for(const script of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(script[1].trim())new Function(script[1]);
console.log('Private playback synchronization: '+(count-syncBefore)+' checks passed');

require('./woodstock-account-regression')().catch(e=>{console.error(e);process.exitCode=1;});

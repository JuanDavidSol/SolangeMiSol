'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {sanitize,combine}=require('../server/woodstock-memory');
const html=fs.readFileSync(path.join(__dirname,'../../woodstock.html'),'utf8');
const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const key='file:test.mp3|1';
const old={tracks:{[key]:{title:'Test',plays:4,finished:3,last:1}}};
assert.equal(sanitize(old).tracks[key].skipped,0);
const newer={tracks:{[key]:{title:'Test',plays:3,finished:1,skipped:2,last:2}}};
const merged=combine([{payload:{memory:old}},{payload:{memory:newer}}]).tracks[key];
assert.deepEqual([merged.plays,merged.finished,merged.skipped],[7,4,2]);
assert.equal(sanitize({tracks:{[key]:{skipped:-5}}}).tracks[key].skipped,0);
const start=script.indexOf('function recordEarlySkip('),end=script.indexOf('function recordMusicCompletion(',start);
assert.ok(start>=0&&end>start);
const ctx=vm.createContext({musicMemoryEnabled:true,memoryCounted:true,audio:{paused:false,duration:180,currentTime:12},musicMemory:{tracks:{[key]:{plays:4,finished:2}}},memoryTrackKey:()=>key,saveMusicMemory:()=>{}});
vm.runInContext(script.slice(start,end),ctx);
ctx.recordEarlySkip({});assert.equal(ctx.musicMemory.tracks[key].skipped,1);
ctx.audio.currentTime=100;ctx.recordEarlySkip({});assert.equal(ctx.musicMemory.tracks[key].skipped,1);
ctx.audio.currentTime=0;ctx.recordEarlySkip({});assert.equal(ctx.musicMemory.tracks[key].skipped,1);
ctx.audio.currentTime=12;ctx.audio.paused=true;ctx.recordEarlySkip({});assert.equal(ctx.musicMemory.tracks[key].skipped,1);
assert.equal(ctx.musicAffinity({plays:4,finished:2,skipped:1}),ctx.musicAffinity({plays:4,finished:2}));
assert.ok(ctx.musicAffinity({plays:4,finished:3})>ctx.musicAffinity({plays:4,finished:0,skipped:3}));
console.log('Woodstock memory regression checks passed');

const micStart=script.indexOf('function supportsFilteredMic('),micEnd=script.indexOf('function canListen()',micStart);
assert.ok(micStart>=0&&micEnd>micStart);
const stopped=[];
const micCtx=vm.createContext({micEpoch:1,micStarting:true,recognition:{abort:()=>stopped.push('abort')},filteredMicStream:{getTracks:()=>[{stop:()=>stopped.push('track')}]}});
vm.runInContext(script.slice(micStart,micEnd),micCtx);
assert.equal(micCtx.supportsFilteredMic('Windows Chrome/158.0'),true);
assert.equal(micCtx.supportsFilteredMic('Android Chrome/158.0 Mobile'),false);
assert.equal(micCtx.supportsFilteredMic('Windows Chrome/134.0'),false);
micCtx.stopRecognition();
assert.deepEqual(stopped,['abort','track']);
assert.equal(micCtx.filteredMicStream,null);
assert.equal(micCtx.recognition,null);
assert.equal(micCtx.micEpoch,2);
assert.ok(script.includes('echoCancellation:true,noiseSuppression:true,autoGainControl:true'));
assert.ok(script.includes('session.start(filteredMicStream.getAudioTracks()[0])'));
console.log('Woodstock microphone lifecycle checks passed');

const optsStart=script.indexOf('function geminiRequestOptions('),optsEnd=script.indexOf('async function askPlayerGemini(',optsStart);
assert.ok(optsStart>=0&&optsEnd>optsStart);
const optsCtx=vm.createContext({});
vm.runInContext(script.slice(optsStart,optsEnd),optsCtx);
assert.equal(optsCtx.geminiRequestOptions(false,false).timeout,12000);
assert.equal(optsCtx.geminiRequestOptions(false,true).tools,false);
assert.equal(optsCtx.geminiRequestOptions(true,true).tools,true);
assert.equal(optsCtx.geminiRequestOptions(true,false).tools,true);
assert.equal(optsCtx.geminiRequestOptions(true,true).timeout,8000);
assert.ok(script.includes('callModel(musical?system:GENERAL_SYSTEM,prompt,musical?1500:3000'));
console.log('Woodstock Gemini request routing checks passed');

assert.equal(optsCtx.decodeGeminiRoute({calls:[],text:'Hola'}).intent,'general');
assert.equal(optsCtx.decodeGeminiRoute({calls:[],text:'Había una vez...'}).text,'Había una vez...');
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'route_player',args:{intent:'control'}}]}).intent,'control');
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'route_player',args:{intent:'query'}}]}).intent,'query');
assert.throws(()=>optsCtx.decodeGeminiRoute({calls:[{name:'route_player',args:{intent:'delete'}}]}));
assert.throws(()=>optsCtx.decodeGeminiRoute({calls:[{name:'route_player',args:{intent:'control',extra:true}}]}));
assert.ok(script.includes("playerTools==='route'?geminiInitialDeclarations():playerFunctionDeclarations()"));
assert.ok(script.includes('reply=await routeGeminiRequest(message)'));
console.log('Woodstock semantic routing contract checks passed');

assert.ok(script.includes("generalTurns,geminiRequestOptions(false,false).timeout,'route'"));

const fallbackStart=script.indexOf('function isGeminiCapacityError('),fallbackEnd=script.indexOf('function showGeminiActive(',fallbackStart);
assert.ok(fallbackStart>=0&&fallbackEnd>fallbackStart);
const fallbackCtx=vm.createContext({});
vm.runInContext(script.slice(fallbackStart,fallbackEnd),fallbackCtx);
assert.equal(fallbackCtx.isGeminiCapacityError(503),true);
assert.equal(fallbackCtx.isGeminiCapacityError(429),false);
assert.equal(fallbackCtx.isGeminiCapacityError(403),false);
const models=['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.7-flash','gemini-3.7-pro','gemini-3.7-flash-preview','gemini-2.5-flash-tts','gemini-2.5-flash-lite'];
assert.equal(Array.from(fallbackCtx.chooseGeminiFallbacks(models[0],models,new Map(),0)).join(','),'gemini-3.1-flash-lite,gemini-2.5-flash-lite');
assert.equal(Array.from(fallbackCtx.chooseGeminiFallbacks(models[0],models,new Map([['gemini-3.1-flash-lite',30000]]),0)).join(','),'gemini-2.5-flash-lite,gemini-3.7-flash');
assert.ok(script.includes('for(let attempt=0;attempt<3;attempt++)'));
assert.ok(script.includes('availableGeminiFallbacks(key,preferred,controller.signal)'));
console.log('Woodstock Gemini capacity failover checks passed');

const quickCall={name:'player_number',args:{action:'volume-set',value:40}};
assert.equal(optsCtx.decodeGeminiRoute({calls:[quickCall]}).intent,'quick');
assert.equal(optsCtx.isQuickPlayerCall({name:'player_transport',args:{action:'next'}}),true);
assert.equal(optsCtx.isQuickPlayerCall({name:'player_transport',args:{action:'memory-play'}}),false);
assert.equal(optsCtx.isQuickPlayerCall({name:'player_number',args:{action:'sleep'}}),false);
assert.throws(()=>optsCtx.decodeGeminiRoute({calls:[quickCall,quickCall]}));
assert.equal(optsCtx.quickCommandMatches({type:'volume-set',value:.4},{type:'volume-set',value:.4}),true);
assert.equal(optsCtx.quickCommandMatches({type:'volume-set',value:.4},{type:'volume-set',value:.5}),false);
assert.equal(optsCtx.quickCommandMatches({type:'next'},null),false);
assert.ok(script.includes("quickCommandMatches(command,fallbackPlayerCommand(message)))return await executeVoiceCommand(command)"));
console.log('Woodstock quick command checks passed');

const favNormalize=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const favStart=script.indexOf('function favoriteMutationAllowed('),favEnd=script.indexOf('async function routeGeminiRequest(',favStart);
assert.ok(favStart>=0&&favEnd>favStart);
const favCtx=vm.createContext({normalizeVoiceText:favNormalize});
vm.runInContext(script.slice(favStart,favEnd),favCtx);
const prev=[{role:'model',parts:[{text:'¿Quieres marcarla como favorita?'}]}];
assert.equal(favCtx.favoriteMutationAllowed('sí márcalo como ahorita',prev),true);
assert.equal(favCtx.favoriteMutationAllowed('marca Say Yes To Heaven como favorita',[]),true);
assert.equal(favCtx.favoriteMutationAllowed('no la marques como favorita',prev),false);
assert.equal(favCtx.favoriteMutationAllowed('¿es favorita?',prev),false);
assert.equal(favCtx.favoriteMutationAllowed('marca esa',[]),false);
const favTracks=[{title:'Say Yes To Heaven',artist:'Lana Del Rey'},{title:'Say Yes To Heaven',artist:'Other'},{title:'Another Song',artist:'Lana Del Rey'}];
assert.equal(favCtx.exactFavoriteCandidates(favTracks,'Say Yes To Heaven','Lana Del Rey',favNormalize).length,1);
assert.equal(favCtx.exactFavoriteCandidates(favTracks,'Say Yes To Heaven','',favNormalize).length,2);
assert.equal(favCtx.exactFavoriteCandidates(favTracks,'Say Yes To Heaven','Wrong',favNormalize).length,0);
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_favorite_track',args:{title:'Say Yes To Heaven',artist:'Lana Del Rey',enabled:true}}]}).intent,'favorite-track');
assert.ok(script.includes('selected.favorite=cmd.value'));
console.log('Woodstock contextual favorite checks passed');

const intentStart=script.indexOf('function favoriteRequestTarget('),intentEnd=script.indexOf('function favoriteMutationAllowed(',intentStart);
assert.ok(intentStart>=0&&intentEnd>intentStart);
vm.runInContext(script.slice(intentStart,intentEnd),favCtx);
const norm=s=>favNormalize(s).replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim();
const artistIntent=favCtx.explicitFavoriteIntent('agrega a Lana del Rey a mis favoritos',favTracks,[],norm);
assert.equal(artistIntent.type,'favorite-artist');
assert.equal(artistIntent.name,'Lana Del Rey');
assert.equal(favCtx.explicitFavoriteIntent('Cuáles son mis favoritos',[],[],norm).scope,'all');
assert.equal(favCtx.explicitFavoriteIntent('¿Cuáles son mis artistas favoritos?',[],[],norm).scope,'artists');
assert.equal(favCtx.explicitFavoriteIntent('mis canciones favoritas',[],[],norm).scope,'tracks');
assert.equal(favCtx.explicitFavoriteIntent('agrega Say Yes To Heaven a mis favoritos',favTracks,[],norm),null);
assert.equal(favCtx.explicitFavoriteIntent('no agregues a Lana del Rey a mis favoritos',favTracks,[],norm),null);
assert.equal(favCtx.explicitFavoriteIntent('agrega a la artista Lana del Rey a mis favoritos',[],[],norm).name,'Lana del Rey');
assert.equal(favCtx.artistFavoritesFromPreferences(['Me gusta el artista Lana Del Rey','Me gusta el jazz']).join(','),'Lana Del Rey');
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_favorite_list',args:{scope:'all'}}]}).intent,'favorite-list');
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_favorite_artist',args:{name:'Lana Del Rey'}}]}).intent,'favorite-artist');
console.log('Woodstock artist and track favorite intent checks passed');

const confirmationStart=script.indexOf('function favoriteConfirmationAnswer('),confirmationEnd=script.indexOf('function favoriteMutationAllowed(',confirmationStart);
assert.ok(confirmationStart>=0&&confirmationEnd>confirmationStart);
vm.runInContext(script.slice(confirmationStart,confirmationEnd),favCtx);
assert.equal(favCtx.favoriteConfirmationAnswer('sí sí',norm),'yes');
assert.equal(favCtx.favoriteConfirmationAnswer('no gracias',norm),'no');
assert.equal(favCtx.favoriteConfirmationAnswer('pon otra canción',norm),null);
const confirmationHistory=[{role:'user',parts:[{text:'Agrega esa canción a mis favoritos'}]},{role:'model',parts:[{text:'¿Te refieres a "Say Yes To Heaven" de Lana Del Rey?'}]}];
const confirmed=favCtx.favoriteConfirmationFromHistory('sí sí',confirmationHistory,norm);
assert.equal(confirmed.title,'Say Yes To Heaven');
assert.equal(confirmed.artist,'Lana Del Rey');
assert.equal(confirmed.value,true);
assert.equal(favCtx.favoriteConfirmationFromHistory('no',confirmationHistory,norm),null);
assert.equal(favCtx.favoriteConfirmationFromHistory('sí', [{role:'user',parts:[{text:'¿Cuáles son mis favoritas?'}]},confirmationHistory[1]],norm),null);
assert.equal(favCtx.explicitFavoriteIntent('Quiero que pongas a la canción Lana del Rey a mis favoritos',favTracks,[],norm).type,'favorite-clarify-artist');
const uniqueSong=[favTracks[0]];
assert.equal(favCtx.explicitFavoriteIntent('Quiero que pongas la canción Say Yes To Heaven a mis favoritos',uniqueSong,[],norm).type,'favorite-track');
assert.ok(script.includes('conversationCore.clear(); chatFeed.replaceChildren()'));
console.log('Woodstock favorite confirmation checks passed');

const rankStart=script.indexOf('function rankedMemoryTracks('),rankEnd=script.indexOf('function musicMemorySummary(',rankStart);
assert.ok(rankStart>=0&&rankEnd>rankStart);
const rankCtx=vm.createContext({cleanVoiceCommand:norm});
vm.runInContext(script.slice(rankStart,rankEnd),rankCtx);
assert.equal(rankCtx.parseMemoryRank('Reproduce la segunda canción más escuchada').value,2);
assert.equal(rankCtx.parseMemoryRank('Pon Reproduce La segunda canción más escuchada').value,2);
assert.equal(rankCtx.parseMemoryRank('Pon el tercer tema más reproducido').value,3);
assert.equal(rankCtx.parseMemoryRank('Pon la canción más escuchada').value,1);
assert.equal(rankCtx.parseMemoryRank('Reproduce la 4 canción más escuchada').value,4);
assert.equal(rankCtx.parseMemoryRank('No reproduzcas la segunda canción más escuchada'),null);
assert.equal(rankCtx.parseMemoryRank('Reproduce la 0 canción más escuchada'),null);
const ranked=rankCtx.rankedMemoryTracks({tracks:{a:{plays:4,last:10},b:{plays:8,last:2},c:{plays:4,last:20},d:{plays:0,last:30}}});
assert.equal(Array.from(ranked,r=>r.key).join(','),'b,c,a');
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_memory_rank',args:{position:2}}]}).intent,'memory-rank');
assert.ok(script.includes('const row=rows[cmd.value-1]'));
assert.ok(script.includes('tracks.findIndex(t=>memoryTrackKey(t)===row.key)'));
console.log('Woodstock most-played ranking checks passed');

const queryStart=script.indexOf('function artistMatchesTrack('),queryEnd=script.indexOf('function playerFunctionDeclarations(',queryStart);
assert.ok(queryStart>=0&&queryEnd>queryStart);
const queryCtx=vm.createContext({});
vm.runInContext(script.slice(queryStart,queryEnd),queryCtx);
const queryTracks=[
 {id:'a',title:'Heaven',artist:'Lana Del Rey',genre:'Pop',duration:240,added:10,favorite:true},
 {id:'b',title:'Blue',artist:'Lana Del Rey',genre:'Pop',duration:180,added:30,favorite:true},
 {id:'c',title:'Quiet',artist:'Other',genre:'Jazz',duration:360,added:20,favorite:false},
 {id:'d',title:'New',artist:'Other',genre:'Jazz',duration:120,added:40,favorite:true},
 {id:'e',title:'Unknown',artist:'Other',genre:'Jazz',duration:NaN,added:50,favorite:false}];
const queryMemory={tracks:{a:{plays:8,last:12,skipped:2},b:{plays:3,last:15},c:{plays:5,last:20,skipped:4}}};
const queryLists=[{name:'Study',ids:['a','c']}];
const findQuery=(q)=>queryCtx.queryMusicCollection(queryTracks,queryMemory,queryLists,q,norm,t=>t.id);
const queryIds=q=>Array.from(findQuery(q).rows,r=>r.track.id).join(',');
assert.equal(queryIds({source:'favorites',artist:'lana del rey',sort:'least_played'}),'b,a');
assert.equal(queryIds({source:'heard',sort:'most_played',position:2,limit:1}),'c');
assert.equal(queryIds({source:'unheard',sort:'newest'}),'e,d');
assert.equal(queryIds({source:'skipped',sort:'most_skipped'}),'c,a');
assert.equal(queryIds({source:'all',genre:'jazz',minSeconds:100,maxSeconds:400,sort:'longest'}),'c,d');
assert.equal(queryIds({source:'all',playlist:'study',sort:'longest'}),'c,a');
assert.equal(queryIds({source:'all',search:'heaven',sort:'title'}),'a');
assert.equal(findQuery({source:'all',playlist:'missing'}).error,'No encontré esa lista de reproducción.');
assert.equal(findQuery({source:'favorites',sort:'title',position:10}).total,3);
assert.equal(findQuery({source:'favorites',sort:'title',position:10}).rows.length,0);
assert.equal(queryTracks[0].favorite,true);
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_query_tracks',args:{source:'favorites',sort:'least_played',operation:'list'}}]}).intent,'query-tracks');
console.log('Woodstock unified collection query checks passed');

assert.equal(Array.from(queryCtx.collectionActionSelection([{duration:120},{duration:NaN},{duration:250},{duration:60}],180),r=>r.duration).join(','),'120,60');
assert.equal(queryCtx.collectionActionSelection([{duration:300}],120).length,0);
assert.equal(queryCtx.collectionActionAllowed('crea una lista con mis favoritas',norm),true);
assert.equal(queryCtx.collectionActionAllowed('podrías agregar mis canciones más escuchadas a estudio',norm),true);
assert.equal(queryCtx.collectionActionAllowed('no reproduzcas mis favoritas',norm),false);
assert.equal(queryCtx.collectionActionAllowed('cómo puedo crear una lista',norm),false);
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_collection_action',args:{source:'favorites',sort:'least_played',operation:'play_set'}}]}).intent,'collection-action');
const contractStart=script.indexOf('function playerFunctionDeclarations('),contractEnd=script.indexOf('const readOnlyPlayerActions=',contractStart);
const contractCtx=vm.createContext({});
vm.runInContext(script.slice(contractStart,contractEnd),contractCtx);
const actionArgs={source:'favorites',sort:'least_played',operation:'playlist_create',name:'Estudio',limit:5,maxTotalSeconds:3600};
assert.equal(contractCtx.decodePlayerCall({name:'player_collection_action',args:actionArgs}).type,'collection-action');
assert.equal(contractCtx.decodePlayerCall({name:'player_collection_action',args:{...actionArgs,name:undefined}}),null);
assert.equal(contractCtx.decodePlayerCall({name:'player_collection_action',args:{...actionArgs,limit:101}}),null);
assert.equal(contractCtx.decodePlayerCall({name:'player_collection_action',args:{...actionArgs,maxTotalSeconds:-1}}),null);
assert.equal(contractCtx.decodePlayerCall({name:'player_query_tracks',args:{source:'all',sort:'title',operation:'list',limit:31}}),null);
assert.ok(script.includes('No la sobrescribí.'));
assert.ok(script.includes('No cambié la cola.'));
console.log('Woodstock collection action checks passed');

assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_transport',args:{action:'next'}},{name:'player_number',args:{action:'volume-set',value:30}}]}).intent,'sequence');
const seqStart=script.indexOf('function sequenceCommandAllowed('),seqEnd=script.indexOf('function decodeGeminiRoute(',seqStart);
assert.ok(seqStart>=0&&seqEnd>seqStart);
const seqCtx=vm.createContext({});
vm.runInContext(script.slice(seqStart,seqEnd),seqCtx);
assert.equal(seqCtx.sequenceCommandAllowed('pon mis favoritas y baja el volumen',norm),true);
assert.equal(seqCtx.sequenceCommandAllowed('cómo puedo poner mis favoritas y bajar el volumen',norm),false);
assert.equal(seqCtx.sequenceStepBlocked('No encontré canciones disponibles. No cambié nada.',norm),true);
assert.equal(seqCtx.sequenceStepBlocked('Seleccioné la canción, pero no pude iniciar la reproducción.',norm),true);
assert.equal(seqCtx.sequenceStepBlocked('Volumen al 30 por ciento.',norm),false);
(async()=>{
 const steps=[];
 const result=await seqCtx.runVerifiedSequence(['play','favorite','volume'],async cmd=>{steps.push(cmd);return cmd==='play'?'No pude iniciar la reproducción.':'Correcto.';},()=>false,norm);
 assert.equal(steps.join(','),'play');
 assert.ok(result.includes('2 acciones sin ejecutar'));
 const done=[];
 await seqCtx.runVerifiedSequence(['play','favorite','volume'],async cmd=>{done.push(cmd);return 'Correcto.';},()=>false,norm);
 assert.equal(done.join(','),'play,favorite,volume');
 console.log('Woodstock ordered execution checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});

const contextStart=script.indexOf('function musicSelectionSnapshot('),contextEnd=script.indexOf('function queryMusicCollection(',contextStart);
assert.ok(contextStart>=0&&contextEnd>contextStart);
const contextCtx=vm.createContext({});
vm.runInContext(script.slice(contextStart,contextEnd),contextCtx);
const selection=contextCtx.musicSelectionSnapshot({rows:[{track:queryTracks[0]},{track:queryTracks[2]}],start:3,total:9},{source:'heard'},100);
const selected=contextCtx.resolveMusicSelection(selection,[queryTracks[2],queryTracks[0]],5,1,101);
assert.equal(selected.rows[0].track.id,'c');
assert.equal(selected.rows[0].index,0);
assert.ok(contextCtx.resolveMusicSelection(selection,queryTracks,3,1,101).error);
assert.ok(contextCtx.resolveMusicSelection(selection,[queryTracks[0]],5,1,101).error);
assert.ok(contextCtx.resolveMusicSelection(selection,queryTracks,4,1,700000).error);
assert.equal(contextCtx.parseSelectionReference('reproduce la segunda',norm).position,2);
assert.equal(contextCtx.parseSelectionReference('marca la tercera como favorita',norm).operation,'favorite');
assert.equal(contextCtx.parseSelectionReference('quita la cuarta de mis favoritas',norm).operation,'unfavorite');
assert.equal(contextCtx.parseSelectionReference('reproduce la segunda canción más escuchada',norm),null);
assert.equal(contextCtx.selectionActionAllowed('reproduce la segunda de la cola',{operation:'play'},norm),false);
assert.equal(contextCtx.selectionActionAllowed('agrega los primeros resultados a la cola',{operation:'queue'},norm),true);
assert.equal(contextCtx.selectionActionAllowed('no marques la segunda como favorita',{operation:'favorite'},norm),false);
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_selection_action',args:{operation:'play',position:2,limit:1}}]}).intent,'selection-action');
assert.equal(contractCtx.decodePlayerCall({name:'player_selection_action',args:{operation:'play',position:2,limit:2}}),null);
console.log('Woodstock stable selection reference checks passed');

const recStart=script.indexOf('function preferenceSignals('),recEnd=script.indexOf('function rankedMemoryTracks(',recStart);
assert.ok(recStart>=0&&recEnd>recStart);
const recCtx=vm.createContext({});
vm.runInContext(script.slice(recStart,recEnd),recCtx);
const recLibrary=[
 {id:'a',title:'Heaven',artist:'Lana Del Rey',genre:'Pop',favorite:true},
 {id:'b',title:'Blue',artist:'Lana Del Rey',genre:'Pop'},
 {id:'c',title:'Quiet',artist:'Other',genre:'Jazz'},
 {id:'d',title:'New',artist:'Other',genre:'Jazz'},
 {id:'e',title:'Loud',artist:'Band',genre:'Metal',favorite:true}];
const recMemory={preferences:['Me gusta el artista Lana Del Rey','No me gusta el género Metal'],tracks:{a:{plays:8,finished:6,last:10,artist:'Lana Del Rey',genre:'Pop'},c:{plays:3,finished:2,last:20,artist:'Other',genre:'Jazz'},e:{plays:9,artist:'Band',genre:'Metal'}}};
const recommendations=(options)=>recCtx.recommendMusicTracks(recLibrary,recMemory,options,norm,t=>t.id,100000);
const recIds=options=>Array.from(recommendations(options),r=>r.track.id);
assert.equal(recIds({mode:'balanced',limit:5})[0],'a');
assert.equal(recIds({mode:'balanced',limit:5}).includes('e'),false);
assert.equal(recIds({mode:'discover',limit:5}).join(','),'b,d');
assert.equal(recIds({mode:'favorites',limit:5}).join(','),'a');
assert.equal(recIds({mode:'rediscover',limit:5}).join(','),'a,c');
assert.equal(recIds({mode:'balanced',genre:'Jazz',limit:5}).join(','),'c,d');
assert.equal(recIds({mode:'balanced',excludeId:'a',limit:5}).includes('a'),false);
assert.equal(recCtx.parsePersonalRecommendation('pon algo que me guste',norm).operation,'play');
assert.equal(recCtx.parsePersonalRecommendation('recomiéndame canciones según mis gustos',norm).operation,'list');
assert.equal(recCtx.personalRecommendationAllowed('cómo puedo reproducir música según mis gustos',{operation:'play'},norm),false);
assert.equal(recCtx.personalRecommendationAllowed('crea una playlist según mis gustos',{operation:'playlist'},norm),true);
assert.equal(optsCtx.decodeGeminiRoute({calls:[{name:'player_personal_recommendation',args:{operation:'list',mode:'discover',limit:5}}]}).intent,'personal-recommendation');
assert.equal(contractCtx.decodePlayerCall({name:'player_personal_recommendation',args:{operation:'playlist',mode:'balanced',limit:5}}),null);
console.log('Woodstock personalized music recommendation checks passed');

const prefStart=script.indexOf('function preferenceTargetMatches('),prefEnd=script.indexOf('function parseMusicMemoryCommand(',prefStart);
assert.ok(prefStart>=0&&prefEnd>prefStart);
vm.runInContext(script.slice(prefStart,prefEnd),recCtx);
const localPrefs=['Me gusta el jazz','Me gusta el artista Lana Del Rey'];
const parsePref=t=>recCtx.parsePreferenceEdit(t,norm);
const editPref=(t,remote=[])=>recCtx.planPreferenceEdit(localPrefs,remote,parsePref(t),norm);
assert.equal(parsePref('muestra mis preferencias musicales locales').type,'preference-list');
assert.equal(editPref('olvida mi preferencia 2').next.join(','),'Me gusta el jazz');
assert.equal(editPref('cambia mi preferencia 1 a No me gusta el jazz').next[0],'No me gusta el jazz');
assert.equal(editPref('olvida que me gusta el jazz').next[0],localPrefs[1]);
assert.ok(editPref('olvida mi preferencia 3').error);
assert.ok(editPref('olvida mi preferencia 1',['Me gusta el jazz']).error);
assert.ok(editPref('cambia mi preferencia 1 a Me gusta el artista Lana Del Rey').error);
assert.ok(editPref('cambia mi preferencia 1 a Me gusta mi contraseña').error);
assert.equal(parsePref('borra mi memoria musical'),null);
assert.equal(parsePref('no olvides mi preferencia 1'),null);
assert.equal(localPrefs.length,2);
console.log('Woodstock local preference edit checks passed');

const artistCommand=queryCtx.parseArtistPlayback('Pon la canción de Lana del Rey de mis favoritos',norm);
assert.equal(artistCommand.artist,'lana del rey');
assert.equal(artistCommand.favorites,true);
assert.equal(queryCtx.parseArtistPlayback('Pon la canción de Lana del Rey',norm).favorites,false);
assert.equal(queryCtx.parseArtistPlayback('Pon música de Lana del Rey',norm).multiple,true);
assert.equal(queryCtx.parseArtistPlayback('Pon la canción de Lana del Rey y baja el volumen',norm),null);
assert.equal(queryCtx.artistMatchesTrack({artist:'',file:{name:'Lana Del Rey - Say Yes To Heaven.mp3'}},'Lana del Rey',norm),true);
assert.equal(queryCtx.artistMatchesTrack({artist:'Unknown Artist',title:'Lana Del Rey - Blue Jeans'},'Lana del Rey',norm),true);
assert.equal(queryCtx.artistMatchesTrack({artist:'Other',title:'Lana Del Rey tribute'},'Lana del Rey',norm),false);
const artistHistory=[{role:'user',parts:[{text:'Agrega un artista a mis favoritos'}]},{role:'model',parts:[{text:'¿Qué artista quieres guardar como favorito?'}]}];
assert.equal(queryCtx.favoriteArtistReply('Lana del Rey',artistHistory,norm).name,'Lana del Rey');
assert.equal(queryCtx.favoriteArtistReply('Lana del Rey',[],norm),null);
assert.equal(queryCtx.favoriteArtistReply('no gracias',artistHistory,norm),null);
assert.equal(queryCtx.favoriteArtistReply('Pon la canción de Lana del Rey',artistHistory,norm),null);
const untagged=[{id:'x',file:{name:'Lana Del Rey - Blue Jeans.mp3'},favorite:true},{id:'y',artist:'Lana Del Rey',favorite:false}];
assert.equal(queryCtx.queryMusicCollection(untagged,{tracks:{}},[],{source:'favorites',artist:'Lana del Rey',sort:'title'},norm,t=>t.id).total,1);
console.log('Woodstock artist playback and clarification checks passed');


// 7.4.0: conversation core transitions use the production source, not a mock state machine.
const coreStart=script.indexOf('function createConversationCore('),coreEnd=script.indexOf('const conversationCore=createConversationCore()',coreStart);
const freshStart=script.indexOf('function contextFresh('),freshEnd=script.indexOf('function conversationalHistoryQuestion(',freshStart);
const centralCtx=vm.createContext({});
vm.runInContext(script.slice(coreStart,coreEnd)+script.slice(contextStart,contextEnd)+script.slice(freshStart,freshEnd),centralCtx);
const createCore=centralCtx.createConversationCore,coreNorm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
let coreChecks=0;
function coreCheck(fn){fn();coreChecks++;}
const t740=1800000000000,rows740=[{id:'one',position:1},{id:'two',position:2},{id:'three',position:3}];
function publishList(core,now,rows=rows740){
 core.begin('text',now);core.route('Gemini');
 core.selection={items:rows,expires:now+600000};
 core.mark(centralCtx.musicSelectionAnchor(core.selection,now),now);core.finish(false,now+1);core.end();
}
function publishSetting(core,now){core.begin('text',now);core.route('plan de ajustes');core.mark({kind:'setting',target:'volume',value:.6},now);core.finish(false,now+1);core.end();}
for(const turns of [1,5,50,100,200])for(const interval of [10,100,3000,12000]){
 const core=createCore();publishList(core,t740);
 for(let j=1;j<=turns;j++)publishSetting(core,t740+j*interval);
 const now=t740+turns*interval+2,previous=core.begin('voice',now);
 const explicit=core.ordinalAnchor('reproduce la opción 3 de la lista anterior',coreNorm,previous,now);
 const implicit=core.ordinalAnchor('reproduce la opción 3',coreNorm,previous,now);
 coreCheck(()=>assert.equal(explicit?.kind,now-t740<=600000?'list':'setting'));
 coreCheck(()=>assert.equal(implicit?.kind,'setting'));
 if(explicit?.kind==='list')coreCheck(()=>assert.equal(explicit.items[2].id,'three'));
 coreCheck(()=>assert.equal(core.log.length,Math.min(30,turns+1)));
 coreCheck(()=>assert.equal(core.trace.source,'voz'));
 core.end();
}
for(const cause of ['blocked','ambiguous','new conversation','error','clear','new list']){
 const core=createCore();publishList(core,t740);
 core.begin('text',t740+10);
 if(cause==='blocked'){core.resolve('rechazada');core.finish(false,t740+11);}
 if(cause==='ambiguous'){core.mark({kind:'track',trackId:'one'},t740+10);core.mark({kind:'track',trackId:'two'},t740+10);core.finish(false,t740+11);}
 if(cause==='new conversation')core.finish(false,t740+11);
 if(cause==='error')core.abort(t740+11,'tiempo de espera');
 if(cause==='clear')core.clear();
 if(cause==='new list'){core.mark({kind:'list',items:[{id:'new',position:3}]},t740+10);core.finish(false,t740+11);}
 core.end();
 coreCheck(()=>assert.equal(core.list?.items[0]?.id||null,cause==='new list'?'new':null));
 coreCheck(()=>assert.equal(core.log.at(-1)?.outcome,cause==='clear'?undefined:cause==='error'?'error':cause==='blocked'?'rechazada':cause==='new list'?'referencia registrada':'respuesta'));
}
const core740=createCore();publishList(core740,t740);
const saved740=core740.begin('text',t740+599999);
core740.mark({...saved740,trackId:'three'},t740+600001);core740.finish(false,t740+600001);core740.end();
coreCheck(()=>assert.equal(core740.anchor,null));
coreCheck(()=>assert.equal(core740.list,null));
core740.begin('voice',t740+600010);core740.route('selección numerada');core740.resolve('rechazada','ninguna');core740.finish(false,t740+600011);core740.end();
coreCheck(()=>assert.equal(core740.log.at(-1).outcome,'rechazada'));
coreCheck(()=>assert.equal(core740.log.at(-1).duration,1));
coreCheck(()=>assert.equal(JSON.stringify(core740.log).includes('three'),false));
core740.choices.items=['one'];core740.pendingFavorite={trackId:'one'};core740.clear();
coreCheck(()=>assert.equal(core740.choices.items.length,0));
coreCheck(()=>assert.equal(core740.pendingFavorite,null));
coreCheck(()=>assert.equal(core740.log.length,0));
console.log('Woodstock conversation core: '+coreChecks+' checks passed (up to 200 turns, expiry, privacy and diagnostic lifecycle)');

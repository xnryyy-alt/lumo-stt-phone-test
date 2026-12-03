(()=>{'use strict';
const SCRIPT='https://cdn.jsdelivr.net/npm/vosk-browser@0.0.5/dist/vosk.js';
const MODEL='https://huggingface.co/pwndl11/vosk-model-small-en-us-0.15/resolve/main/model.tar.gz';
const $=id=>document.getElementById(id);
const els={status:$('status'),load:$('load'),loadhint:$('loadhint'),start:$('start'),stop:$('stop'),final:$('final'),partial:$('partial'),clear:$('clear'),debug:$('debug')};
let model=null,recognizer=null,stream=null,context=null,source=null,processor=null,sink=null;
let recording=false,loading=false,turn=0,finalLines=[],partialText='',frames=0,voiceFrames=0,events=0,peak=0,lastPartial='';
const health=document.createElement('div');health.style.cssText='margin:12px 0;padding:11px;background:#1f1a22;border:1px solid #51404e;border-radius:10px;font-size:13px;white-space:pre-line';
els.stop.parentElement.after(health);
function stats(message=''){health.textContent='Диагностика: аудиокадры '+frames+' · кадры с сигналом '+voiceFrames+'\nУровень сигнала (пик): '+Math.round(peak*100)+'% · события Vosk: '+events+(message?'\n'+message:'');}
function note(t,bad=false){els.status.textContent=t;els.status.classList.toggle('bad',bad);}
function log(err){const t=String(err?.message||err);els.debug.textContent=(new Date().toLocaleTimeString()+' — '+t+'\n'+els.debug.textContent).slice(0,4000);}
function redraw(){els.final.textContent=finalLines.join(' ').trim()||'Пока пусто';els.partial.textContent=partialText||'—';}
function controls(){els.load.disabled=loading||!!model;els.start.disabled=loading||!model||recording;els.stop.disabled=!recording;}
function permitted(){if(!window.isSecureContext)throw Error('Нужен HTTPS.');if(!navigator.mediaDevices?.getUserMedia)throw Error('Нет доступа к микрофону.');if(!window.WebAssembly||!(window.AudioContext||window.webkitAudioContext))throw Error('WebAssembly или Web Audio API недоступны.');}
function loadScript(src){return new Promise((resolve,reject)=>{if(window.Vosk)return resolve();const e=document.createElement('script');e.src=src;e.async=true;e.referrerPolicy='no-referrer';e.onload=()=>window.Vosk?resolve():reject(Error('Библиотека без Vosk API'));e.onerror=()=>reject(Error('Ошибка загрузки библиотеки Vosk'));document.head.append(e);});}
async function load(){if(loading||model)return;loading=true;controls();try{permitted();note('Загружаю библиотеку…');els.loadhint.textContent='Сетевые запросы к CDN и Hugging Face';await loadScript(SCRIPT);note('Загружаю английскую модель (~41 МБ)…');model=await window.Vosk.createModel(MODEL);if(!model?.KaldiRecognizer)throw Error('Нет конструктора распознавателя');els.loadhint.textContent='Модель готова';note('Модель загружена. Нажми «Говорить».');}catch(e){log(e);note('Модель недоступна: '+(e.message||e),true);if(model?.terminate)model.terminate();model=null;}finally{loading=false;controls();}}
function disposeInput(){recording=false;try{if(processor){processor.onaudioprocess=null;processor.disconnect();}}catch{}try{source?.disconnect();}catch{}try{sink?.disconnect();}catch{}try{stream?.getTracks().forEach(x=>x.stop());}catch{}try{context?.close();}catch{}processor=source=sink=stream=context=null;controls();}
async function start(){if(!model||recording)return;const id=++turn;try{permitted();note('Запрашиваю микрофон…');stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});if(id!==turn){stream.getTracks().forEach(x=>x.stop());return;}
context=new (window.AudioContext||window.webkitAudioContext)();await context.resume();if(id!==turn){disposeInput();return;}
recognizer=new model.KaldiRecognizer();frames=voiceFrames=events=peak=0;lastPartial='';finalLines=[];partialText='';redraw();stats('Частота аудио: '+context.sampleRate+' Гц');
recognizer.on('result',message=>{if(id!==turn)return;events++;const v=String(message?.result?.text||'').trim();if(v)finalLines.push(v);partialText='';redraw();stats();});
recognizer.on('partialresult',message=>{if(id!==turn)return;events++;partialText=String(message?.result?.partial||'').trim();if(partialText)lastPartial=partialText;redraw();stats();});
recognizer.on('error',error=>{if(id!==turn)return;log(error);note('Ошибка Vosk — открой «Диагностика».',true);});
source=context.createMediaStreamSource(stream);processor=context.createScriptProcessor(4096,1,1);sink=context.createGain();sink.gain.value=0;
processor.onaudioprocess=e=>{if(!recording)return;frames++;let d=e.inputBuffer.getChannelData(0),power=0;for(let i=0;i<d.length;i+=8)power+=d[i]*d[i];const rms=Math.sqrt(power/Math.ceil(d.length/8));if(rms>0.007)voiceFrames++;peak=Math.max(peak,rms);if(frames%16===0)stats('Частота аудио: '+context.sampleRate+' Гц');try{recognizer.acceptWaveform(e.inputBuffer);}catch(error){log(error);note('Ошибка передачи аудио в Vosk',true);stop();}};
source.connect(processor);processor.connect(sink);sink.connect(context.destination);recording=true;controls();note('Микрофон активен. Говори по-английски.');
}catch(e){log(e);note('Ошибка микрофона: '+(e.message||e),true);++turn;disposeInput();try{recognizer?.remove();}catch{}recognizer=null;}}
function stop(){if(!recording)return;const id=turn;disposeInput();stats();if(!frames){note('Аудиокадры не поступили: проверь разрешение микрофона.',true);return;}if(!voiceFrames){note('Микрофон передал кадры, но почти без звука.',true);return;}note('Звук получен. Ожидаю распознавание…');setTimeout(()=>{if(id!==turn||recording)return;if(!finalLines.length&&!events){note('Звук есть, но Vosk не прислал событий. Сделай скриншот.',true);stats('Vosk не отвечает');}else if(!finalLines.length&&lastPartial){note('Получены предварительные слова, но не готовая расшифровка.');els.partial.textContent=lastPartial+' (предварительно)';}else if(!finalLines.length){note('Vosk отвечал, но не распознал слов.');}},3500);}
function clear(){++turn;disposeInput();try{recognizer?.remove();}catch{}recognizer=null;frames=voiceFrames=events=peak=0;lastPartial='';finalLines=[];partialText='';redraw();stats();note(model?'Модель готова.':'Модель не загружена.');}
els.load.addEventListener('click',load);els.start.addEventListener('click',start);els.stop.addEventListener('click',stop);els.clear.addEventListener('click',clear);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&recording){stop();note('Запись остановлена при переключении приложения.');}});window.addEventListener('pagehide',()=>{++turn;disposeInput();try{recognizer?.remove();model?.terminate();}catch{}});
try{permitted();note('Браузер поддерживает основные API. Загрузку запускаешь ты.');}catch(e){note(String(e.message||e),true);els.load.disabled=true;log(e);}redraw();stats();controls();
})();

import {escapeHtml as esc,showStatus} from './ui.js';
import {alert,badge,button,icon} from './components.js';
// Five records per page so the ten-record coursework collections have two pages (1–5, 6–10).
const PAGE_SIZE=5;
const smooth=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
// Original sample documents are read-only; only documents created here can be edited or deleted.
const editableDoc=doc=>doc?._eggtrack_coursework_created===true;
const lockBadge=()=>`<span class="ui-badge ui-badge--neutral ui-badge--plain nosql-lock">${icon('lock')}Read-only sample</span>`;
export function mountNosql(host,api){
 let disposed=false,busy=false,loading=false,collection=null,page=1,search='',meta=[],current=null,selectedId=null,listTicket=0;
 host.innerHTML='<section class="panel nosql"><div class="staff-section-head"><div><h2>ITCC 33 MongoDB Database — Sample / Coursework Dataset</h2><p class="helper">These records are separate from operational farm data.</p></div><p class="nosql-connection" data-nosql-status role="status">Checking connection…</p></div>'
  +alert({tone:'info',body:'MongoDB document model of EggTrack\'s six entities (ITCC 33). Stored separately from live farm data.'})
  +'<div data-nosql-content></div></section>';
 const status=host.querySelector('[data-nosql-status]'),content=host.querySelector('[data-nosql-content]');
 async function overview(){
  try{const info=await api('/nosql/status');if(disposed)return;const connected=info.status==='connected';status.textContent='MongoDB: '+(connected?'Connected':'Disconnected');status.dataset.state=connected?'connected':'disconnected';if(!connected)return;
   meta=(await api('/nosql/collections')).collections;if(disposed)return;
   content.innerHTML='<div class="nosql-toolbar"><div class="field"><label for="nosql-collection">Collection</label><select id="nosql-collection">'+meta.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+' ('+(x.count===null?'unavailable':x.count)+')</option>').join('')+'</select></div>'
    +'<form id="nosql-search" class="nosql-search" role="search"><div class="field"><label for="nosql-query">Search business ID</label><input id="nosql-query" type="search" maxlength="100"></div><button class="button secondary">Search</button></form></div>'
    +'<h3 id="nosql-records-title" tabindex="-1">Records</h3><div data-nosql-list></div><div data-nosql-detail class="nosql-detail"></div>';
   collection=meta[0].name;content.querySelector('select').addEventListener('change',e=>{collection=e.target.value;page=1;search='';content.querySelector('form').reset();void list();});
   content.querySelector('form').addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();search=content.querySelector('#nosql-query').value;page=1;void list();});await list();
  }catch{if(!disposed){status.textContent='MongoDB: Connection unavailable';status.dataset.state='disconnected';content.innerHTML='<p class="helper">Check the MongoDB connection and try again.</p><button class="button secondary" type="button">Retry</button>';content.querySelector('button').onclick=()=>void overview();}}
 }
 // Bring the editor into view only after its content is rendered, then focus its heading.
 function revealDetail(){
  const heading=content.querySelector('[data-nosql-detail] h3');if(!heading)return;
  requestAnimationFrame(()=>{if(disposed||!heading.isConnected)return;heading.scrollIntoView({behavior:smooth(),block:'start'});heading.focus({preventScroll:true});});
 }
 function clearDetail(){current=null;selectedId=null;const detail=content.querySelector('[data-nosql-detail]');if(detail)detail.innerHTML='';}
 // Page navigation (Previous/Next) moves between pages of the record list. It closes any open document.
 async function list({focus=null,notice=''}={}){
  const target=content.querySelector('[data-nosql-list]');if(!target)return;
  const ticket=++listTicket;loading=true;clearDetail();
  target.innerHTML='<p class="loading" role="status">Loading records…</p>';
  try{const result=await api('/nosql/collections/'+collection+'/documents?page='+page+'&limit='+PAGE_SIZE+'&search='+encodeURIComponent(search));if(disposed||!target.isConnected||ticket!==listTicket)return;
   const pages=Math.max(1,Math.ceil(result.total/PAGE_SIZE));
   if(page>pages&&result.total>0){page=pages;loading=false;return list({focus,notice});}
   const def=meta.find(x=>x.name===collection).fields;
   const first=result.total?(page-1)*PAGE_SIZE+1:0,last=Math.min(page*PAGE_SIZE,result.total);
   const summary=result.total?'Showing '+first+'–'+last+' of '+result.total+(search?' matching':'')+' records':(search?'No records match that business ID.':'No records in this collection.');
   // The View button keeps the plain name "View"; the business ID cell describes it.
   const row=d=>'<tr data-row="'+esc(d._id)+'"><td id="nosql-id-'+esc(d._id)+'">'+esc(d[def.id])+'</td><td>'+(editableDoc(d)?badge('Coursework record',{tone:'primary',dot:false}):lockBadge())+'</td><td><button type="button" class="text-button" data-view="'+esc(d._id)+'" aria-describedby="nosql-id-'+esc(d._id)+'">View</button></td></tr>';
   target.innerHTML=(notice?'<p class="form-feedback" data-kind="success" role="status">'+esc(notice)+'</p>':'')+
    '<p class="nosql-summary" aria-live="polite"><strong>Page '+page+' of '+pages+'</strong> · '+summary+'</p>'+
    (result.documents.length?'<div class="table-wrap" role="region" aria-label="'+esc(collection)+' documents" tabindex="0"><table><thead><tr><th scope="col">Business ID</th><th scope="col">Record</th><th scope="col">Action</th></tr></thead><tbody>'+result.documents.map(row).join('')+'</tbody></table></div>':'')+
    '<nav class="inline-actions nosql-pages" aria-label="Record pages"><button type="button" class="button secondary" data-prev '+(page<=1?'disabled':'')+'>Previous page</button><button type="button" class="button secondary" data-next '+(page>=pages?'disabled':'')+'>Next page</button><button type="button" class="button primary" data-add>Add document</button></nav>';
   loading=false;
   target.querySelector('[data-prev]').onclick=()=>{if(loading||page<=1)return;page--;void list({focus:'prev'});};
   target.querySelector('[data-next]').onclick=()=>{if(loading||page>=pages)return;page++;void list({focus:'next'});};
   target.querySelector('[data-add]').onclick=()=>{selectRow(null);form(null);revealDetail();};
   for(const button of target.querySelectorAll('[data-view]'))button.onclick=()=>void view(button);
   if(focus){const want=target.querySelector('[data-'+focus+']');const fallback=target.querySelector(focus==='next'?'[data-prev]':'[data-next]');(want&&!want.disabled?want:fallback&&!fallback.disabled?fallback:content.querySelector('#nosql-records-title'))?.focus();}
  }catch(e){if(!disposed&&ticket===listTicket){loading=false;target.innerHTML='<p class="form-feedback" data-kind="error" role="alert">'+esc(e.message)+'</p>';}}
 }
 function selectRow(id){selectedId=id;for(const row of content.querySelectorAll('[data-row]')){const on=row.dataset.row===id;row.classList.toggle('is-selected',on);if(on)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');}}
 async function view(button){
  if(button.disabled)return;
  const id=button.dataset.view,ticket=listTicket,label=button.textContent;
  button.disabled=true;button.textContent='Loading…';
  try{const data=await api('/nosql/collections/'+collection+'/documents/'+id);if(disposed||ticket!==listTicket)return;current=data.document;selectRow(id);form(current);revealDetail();}
  catch(e){if(!disposed&&ticket===listTicket){const detail=content.querySelector('[data-nosql-detail]');detail.innerHTML='<div class="nosql-editor"><h3 tabindex="-1">Document details</h3><p class="form-feedback" data-kind="error" role="alert">'+esc(e.message)+'</p></div>';revealDetail();}}
  finally{if(button.isConnected){button.disabled=false;button.textContent=label;}}
 }
 function backToList(){const button=selectedId&&content.querySelector('[data-view="'+CSS.escape(selectedId)+'"]');const targetEl=button||content.querySelector('#nosql-records-title');targetEl?.scrollIntoView({behavior:smooth(),block:'center'});targetEl?.focus({preventScroll:true});}
 // Editor panel: create (doc null), edit (coursework record) or read-only view (original sample).
 function form(doc){
  const detail=content.querySelector('[data-nosql-detail]'),def=meta.find(x=>x.name===collection).fields,editable=!doc||editableDoc(doc);
  const fields=[...def.strings,...def.dates||[],...def.numbers||[]];
  const intro=doc&&!editable?'<div class="nosql-editor__note">'+lockBadge()+'<p class="helper">Original sample records are preserved (read-only).</p></div>':'<p class="helper">Fields are stored only in the coursework database.</p>';
  detail.innerHTML='<div class="nosql-editor"><h3 id="nosql-detail-title" tabindex="-1">'+(doc?'Document details':'Add document')+'</h3>'+intro+'<form id="nosql-form"><div class="nosql-fields">'+fields.map(key=>{const type=(def.dates||[]).includes(key)?'date':(def.numbers||[]).includes(key)?'number':'text';let value=doc?.[key]??'';if(type==='date')value=String(value).slice(0,10);return '<div class="field"><label for="nosql-field-'+esc(key)+'">'+esc(key)+'</label><input id="nosql-field-'+esc(key)+'" name="'+esc(key)+'" type="'+type+'" '+(type==='number'?'step="any" min="0"':'')+' value="'+esc(value)+'" '+(!editable||doc&&key===def.id?'disabled':'required')+'></div>';}).join('')+'</div><p role="status" class="form-feedback"></p><div class="inline-actions">'+(editable?button({label:doc?'Save changes':'Create document',type:'submit'}):'')+(doc&&editable?button({label:'Delete document',variant:'danger',attrs:{'data-delete':true}}):'')+button({label:'Back to records',variant:'secondary',attrs:{'data-back':true}})+'</div></form></div>';
  const f=detail.querySelector('form');
  f.querySelector('[data-back]').onclick=backToList;
  f.addEventListener('submit',async e=>{e.preventDefault();e.stopPropagation();if(busy)return;const body={};for(const input of f.querySelectorAll('input:not(:disabled)'))body[input.name]=(def.numbers||[]).includes(input.name)?Number(input.value):input.value;busy=true;try{await api('/nosql/collections/'+collection+'/documents'+(doc?'/'+doc._id:''),{method:doc?'PATCH':'POST',body:JSON.stringify(body)});if(!disposed){await list({notice:doc?'Document saved.':'Document created.'});content.querySelector('#nosql-records-title')?.focus();}}catch(error){if(!disposed)showStatus(f.querySelector('.form-feedback'),'error',error.message);}finally{busy=false;}});
  f.querySelector('[data-delete]')?.addEventListener('click',async()=>{if(busy||!window.confirm('Delete this coursework document?'))return;busy=true;try{await api('/nosql/collections/'+collection+'/documents/'+doc._id,{method:'DELETE'});if(!disposed){await list({notice:'Document deleted.'});content.querySelector('#nosql-records-title')?.focus();}}catch(e){if(!disposed)showStatus(f.querySelector('.form-feedback'),'error',e.message);}finally{busy=false;}});
 }
 void overview();return()=>{disposed=true;listTicket++;};
}

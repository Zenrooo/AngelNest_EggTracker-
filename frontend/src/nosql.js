import {escapeHtml as esc,showStatus} from './ui.js';
export function mountNosql(host,api){
 let disposed=false,busy=false,collection=null,page=1,search='',meta=[],current=null;
 host.innerHTML='<section class="panel"><h2>ITCC 33 MongoDB Database — Sample / Coursework Dataset</h2><p class="helper">These records are separate from operational farm data.</p><p data-nosql-status role="status">Checking connection…</p><div data-nosql-content></div></section>';
 const status=host.querySelector('[data-nosql-status]'),content=host.querySelector('[data-nosql-content]');
 async function overview(){
  try{const info=await api('/nosql/status');if(disposed)return;status.textContent='MongoDB: '+(info.status==='connected'?'Connected':'Disconnected');if(info.status!=='connected')return;
   meta=(await api('/nosql/collections')).collections;if(disposed)return;
   content.innerHTML='<div class="field"><label for="nosql-collection">Collection</label><select id="nosql-collection">'+meta.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+' ('+(x.count===null?'unavailable':x.count)+')</option>').join('')+'</select></div><form id="nosql-search"><div class="field"><label for="nosql-query">Search business ID</label><input id="nosql-query" maxlength="100"></div><button class="button secondary">Search</button></form><div data-nosql-list></div><div data-nosql-detail></div>';
   collection=meta[0].name;content.querySelector('select').addEventListener('change',e=>{collection=e.target.value;page=1;search='';content.querySelector('form').reset();void list();});
   content.querySelector('form').addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();search=content.querySelector('#nosql-query').value;page=1;void list();});await list();
  }catch{if(!disposed){status.textContent='MongoDB: Connection unavailable';content.innerHTML='<p class="helper">Check the MongoDB connection and try again.</p><button class="button secondary" type="button">Retry</button>';content.querySelector('button').onclick=()=>void overview();}}
 }
 async function list(){
  const target=content.querySelector('[data-nosql-list]');target.innerHTML='<p role="status">Loading records…</p>';content.querySelector('[data-nosql-detail]').innerHTML='';
  try{const result=await api('/nosql/collections/'+collection+'/documents?page='+page+'&limit=10&search='+encodeURIComponent(search));if(disposed||!target.isConnected)return;
   const def=meta.find(x=>x.name===collection).fields;
   target.innerHTML='<p>'+result.total+' records · Page '+page+'</p><div class="table-wrap"><table><thead><tr><th>Business ID</th><th>Actions</th></tr></thead><tbody>'+result.documents.map(d=>'<tr><td>'+esc(d[def.id])+'</td><td><button type="button" class="text-button" data-view="'+esc(d._id)+'">View</button></td></tr>').join('')+'</tbody></table></div><div class="inline-actions"><button type="button" class="button secondary" data-prev '+(page===1?'disabled':'')+'>Previous</button><button type="button" class="button secondary" data-next '+(page*10>=result.total?'disabled':'')+'>Next</button><button type="button" class="button primary" data-add>Add document</button></div>';
   target.querySelector('[data-prev]').onclick=()=>{page--;void list();};target.querySelector('[data-next]').onclick=()=>{page++;void list();};target.querySelector('[data-add]').onclick=()=>form(null);
   for(const button of target.querySelectorAll('[data-view]'))button.onclick=async()=>{try{const data=await api('/nosql/collections/'+collection+'/documents/'+button.dataset.view);current=data.document;if(!disposed)form(current);}catch(e){if(!disposed)target.insertAdjacentHTML('beforeend','<p role="alert">'+esc(e.message)+'</p>');}};
  }catch(e){if(!disposed)target.innerHTML='<p role="alert">'+esc(e.message)+'</p>';}
 }
 function form(doc){
  const detail=content.querySelector('[data-nosql-detail]'),def=meta.find(x=>x.name===collection).fields,editable=!doc||doc._eggtrack_coursework_created===true;
  const fields=[...def.strings,...def.dates||[],...def.numbers||[]];
  detail.innerHTML='<h3>'+(doc?'Document details':'Add document')+'</h3><p class="helper">'+(doc&&!editable?'Original sample records are preserved.':'Fields are stored only in the coursework database.')+'</p><form id="nosql-form">'+fields.map(key=>{const type=(def.dates||[]).includes(key)?'date':(def.numbers||[]).includes(key)?'number':'text';let value=doc?.[key]??'';if(type==='date')value=String(value).slice(0,10);return '<div class="field"><label for="nosql-field-'+esc(key)+'">'+esc(key)+'</label><input id="nosql-field-'+esc(key)+'" name="'+esc(key)+'" type="'+type+'" '+(type==='number'?'step="any" min="0"':'')+' value="'+esc(value)+'" '+(!editable||doc&&key===def.id?'disabled':'required')+'></div>';}).join('')+'<p role="status" class="form-feedback"></p>'+(editable?'<button class="button primary" type="submit">'+(doc?'Save changes':'Create document')+'</button>':'')+(doc&&editable?' <button class="button secondary" type="button" data-delete>Delete document</button>':'')+'</form>';
  const f=detail.querySelector('form');f.addEventListener('submit',async e=>{e.preventDefault();e.stopPropagation();if(busy)return;const body={};for(const input of f.querySelectorAll('input:not(:disabled)'))body[input.name]=(def.numbers||[]).includes(input.name)?Number(input.value):input.value;busy=true;try{await api('/nosql/collections/'+collection+'/documents'+(doc?'/'+doc._id:''),{method:doc?'PATCH':'POST',body:JSON.stringify(body)});if(!disposed){await list();}}catch(error){if(!disposed)showStatus(f.querySelector('.form-feedback'),'error',error.message);}finally{busy=false;}});
  f.querySelector('[data-delete]')?.addEventListener('click',async()=>{if(busy||!window.confirm('Delete this coursework document?'))return;busy=true;try{await api('/nosql/collections/'+collection+'/documents/'+doc._id,{method:'DELETE'});if(!disposed)await list();}catch(e){if(!disposed)showStatus(f.querySelector('.form-feedback'),'error',e.message);}finally{busy=false;}});
 }
 void overview();return()=>{disposed=true;};
}

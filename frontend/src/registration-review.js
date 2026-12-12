import {escapeHtml as esc,showStatus,setBusy,renderError} from './ui.js';
export function mountRegistrationReview(host,api,{onAccessDenied=()=>{},confirm=message=>window.confirm(message)}={}){
  let disposed=false,busy=false,version=0,state='pending';
  async function load(){
    const ticket=++version;host.innerHTML='<p role="status">Checking registration review availability…</p>';
    try{
      const capability=await api('/registration/capabilities');if(disposed||ticket!==version)return;
      if(capability.enabled!==true){host.innerHTML='<p class="helper">Employee self-signup and approval are disabled.</p>';return;}
      const {registrations,limit}=await api('/employee-registrations?state='+state);if(disposed||ticket!==version)return;
      host.innerHTML='<div class="field"><label for="registration-review-state">Registration status</label><select id="registration-review-state">'+['pending','approved','rejected'].map(v=>'<option value="'+v+'" '+(v===state?'selected':'')+'>'+v+'</option>').join('')+'</select></div><button class="button secondary" type="button" data-review-refresh>Refresh registrations</button><p class="helper">Up to '+esc(limit)+' registrations in this status. Verify identity privately; names do not establish identity. Create employee records using the form above.</p><div class="table-wrap" role="region" aria-label="Employee registrations" tabindex="0"><table><thead><tr><th>Name</th><th>Verified email</th><th>Status</th><th>Review</th></tr></thead><tbody>'+registrations.map(r=>'<tr><td>'+esc(r.fname+' '+r.lname)+'</td><td>'+esc(r.email)+'</td><td>'+esc(r.state)+'</td><td>'+(r.state==='pending'?'<button class="text-button" type="button" data-registration-id="'+esc(r.registration_id)+'">Review registration<span class="sr-only"> '+esc(r.email)+'</span></button>':esc(r.employee_id||'No account link'))+'</td></tr>').join('')+'</tbody></table></div>'+(!registrations.length?'<p class="empty">No registrations in this status.</p>':'')+'<div data-review-detail></div><p class="form-feedback" data-review-feedback role="status"></p>';
      host.querySelector('select').addEventListener('change',event=>{if(!busy){state=event.target.value;void load();}});
      host.querySelector('[data-review-refresh]').addEventListener('click',()=>{if(!busy)void load();});
      for(const button of host.querySelectorAll('[data-registration-id]'))button.addEventListener('click',()=>void review(registrations.find(r=>r.registration_id===button.dataset.registrationId)));
    }catch(error){if(!disposed&&ticket===version){if(error.status===403)onAccessDenied();else renderError(host,error.message,load);}}
  }
  async function review(registration){
    if(busy)return;const ticket=++version,detail=host.querySelector('[data-review-detail]');
    detail.innerHTML='<p role="status">Loading employee choices…</p>';
    try{
      const {users}=await api('/employees');if(disposed||ticket!==version)return;
      const choices=users.filter(e=>e.status==='Active'&&e.position!=='Farm Manager');
      detail.innerHTML='<h3>Review '+esc(registration.fname+' '+registration.lname)+'</h3><p>'+esc(registration.email)+'</p><p class="helper">Select the verified person’s employee record explicitly. Active nonmanager records are shown from the first 500 employees; the backend checks link and invitation conflicts.</p><form id="registration-approval" novalidate><div class="field"><label for="registration-employee">Employee record</label><select id="registration-employee" name="employee_id" required><option value="">Select an employee</option>'+choices.map(e=>'<option value="'+esc(e.employee_id)+'">'+esc(e.employee_id+' — '+e.fname+' '+e.lname+' ('+e.position+')')+'</option>').join('')+'</select></div><div class="inline-actions"><button class="button primary" type="submit">Approve registration</button><button class="button secondary" type="button" data-reject-registration>Reject registration</button></div><p class="form-feedback" role="status"></p></form>';
      const form=detail.querySelector('form'),feedback=form.querySelector('.form-feedback');
      async function decide(action,body,button){
        if(busy)return;
        if(!confirm((action==='approve'?'Approve '+registration.email+' for '+body.employee_id+' with the employee record’s existing role?':'Reject registration for '+registration.email+'?')))return;
        busy=true;setBusy(button,true,'Saving decision…');host.querySelectorAll('button,select').forEach(e=>{e.disabled=true;});
        try{const result=await api('/employee-registrations/'+registration.registration_id+'/'+action,{method:'POST',body:JSON.stringify(body)});if(!disposed){await load();showStatus(host.querySelector('[data-review-feedback]'),'success','Registration '+result.registration.state+'.');}}
        catch(error){if(!disposed){if(error.status===403)onAccessDenied();else showStatus(feedback,'error',error.message);}}
        finally{busy=false;setBusy(button,false);host.querySelectorAll('button,select').forEach(e=>{e.disabled=false;});}
      }
      form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();const id=form.elements.employee_id.value;if(!id){showStatus(feedback,'error','Select an employee record.');return;}void decide('approve',{employee_id:id},form.querySelector('[type="submit"]'));});
      form.querySelector('[data-reject-registration]').addEventListener('click',event=>void decide('reject',{},event.target));
    }catch(error){if(!disposed&&ticket===version){if(error.status===403)onAccessDenied();else renderError(detail,error.message,()=>review(registration));}}
  }
  void load();return()=>{disposed=true;version++;};
}

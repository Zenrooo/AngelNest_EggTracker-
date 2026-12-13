import {escapeHtml as esc,showStatus,setBusy,renderError} from './ui.js';
import {badge} from './components.js';
const stateLabel={pending:'Pending approval',approved:'Approved',rejected:'Rejected'};
const stateTone={pending:'warning',approved:'success',rejected:'danger'};
const shortDate=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?'':d.toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric'});};
export function mountRegistrationReview(host,api,{onAccessDenied=()=>{},confirm=message=>window.confirm(message)}={}){
  let disposed=false,busy=false,version=0,state='pending';
  async function load(){
    const ticket=++version;host.innerHTML='<p role="status">Checking registration review availability…</p>';
    try{
      const capability=await api('/registration/capabilities');if(disposed||ticket!==version)return;
      if(capability.enabled!==true){host.innerHTML='<p class="helper">Employee self-registration is turned off. To turn it on, apply the employee registration migration and set EGGTRACK_REGISTRATION_ENABLED=true with a server-only SUPABASE_SECRET_KEY in the backend .env (see README).</p>';return;}
      const {registrations,limit}=await api('/employee-registrations?state='+state);if(disposed||ticket!==version)return;
      host.innerHTML='<ol class="review-steps helper"><li>Confirm the applicant is really your employee (for example, in person). Names and emails alone do not prove identity.</li><li>If they have no employee record yet, create one above with the correct position.</li><li>Select <strong>Review</strong>, choose their employee record and approve. Their permissions come from that record’s position — applicants never choose a role, and Farm Manager records cannot be approved this way.</li><li>After approval the employee can sign in immediately. Approved requests show which employee record they are linked to.</li></ol>'+
        '<div class="review-toolbar"><div class="field"><label for="registration-review-state">Show requests</label><select id="registration-review-state">'+Object.entries(stateLabel).map(([v,label])=>'<option value="'+v+'" '+(v===state?'selected':'')+'>'+label+'</option>').join('')+'</select></div><button class="button secondary" type="button" data-review-refresh>Refresh</button></div>'+
        (registrations.length?'<div class="table-wrap" role="region" aria-label="Employee registrations" tabindex="0"><table><thead><tr><th scope="col">Name</th><th scope="col">Verified email</th><th scope="col">Requested</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead><tbody>'+registrations.map(r=>'<tr><td>'+esc(r.fname+' '+r.lname)+'</td><td>'+esc(r.email)+'</td><td>'+esc(shortDate(r.requested_at))+'</td><td>'+badge(stateLabel[r.state]||r.state,{tone:stateTone[r.state]||'neutral'})+'</td><td>'+(r.state==='pending'?'<button class="text-button" type="button" data-registration-id="'+esc(r.registration_id)+'">Review<span class="sr-only"> registration '+esc(r.email)+'</span></button>':esc(r.employee_id?'Linked to '+r.employee_id:'No account link'))+'</td></tr>').join('')+'</tbody></table></div><p class="helper">Showing up to '+esc(limit)+' requests.</p>':'<p class="empty">'+(state==='pending'?'No requests are waiting for approval.':'No '+esc(stateLabel[state].toLowerCase())+' requests.')+'</p>')+
        '<div data-review-detail></div><p class="form-feedback" data-review-feedback role="status"></p>';
      host.querySelector('select').addEventListener('change',event=>{if(!busy){state=event.target.value;void load();}});
      host.querySelector('[data-review-refresh]').addEventListener('click',()=>{if(!busy)void load();});
      for(const button of host.querySelectorAll('[data-registration-id]'))button.addEventListener('click',()=>void review(registrations.find(r=>r.registration_id===button.dataset.registrationId)));
    }catch(error){if(!disposed&&ticket===version){if(error.status===403)onAccessDenied();else renderError(host,error.message,load);}}
  }
  async function review(registration){
    if(busy)return;const ticket=++version,detail=host.querySelector('[data-review-detail]');
    detail.innerHTML='<p role="status">Loading employee records…</p>';
    try{
      const {users}=await api('/employees');if(disposed||ticket!==version)return;
      const choices=users.filter(e=>e.status==='Active'&&e.position!=='Farm Manager');
      const available=choices.filter(e=>!e.account_linked);
      detail.innerHTML='<h3>Review request from '+esc(registration.fname+' '+registration.lname)+'</h3><p>Verified email: <strong>'+esc(registration.email)+'</strong></p>'+
        '<form id="registration-approval" novalidate><div class="field"><label for="registration-employee">Link to employee record</label><select id="registration-employee" name="employee_id" required><option value="">Select the matching employee</option>'+
        choices.map(e=>'<option value="'+esc(e.employee_id)+'"'+(e.account_linked?' disabled':'')+'>'+esc(e.employee_id+' — '+e.fname+' '+e.lname+' ('+e.position+')'+(e.account_linked?' — already has a login':''))+'</option>').join('')+'</select>'+
        '<p class="field-hint">'+(available.length?'Only active, non-manager records without a login can be selected.':'No active non-manager employee record is available. Create the employee record above first, then refresh.')+'</p></div>'+
        '<div class="inline-actions"><button class="button primary" type="submit">Approve registration</button><button class="button secondary" type="button" data-reject-registration>Reject registration</button><button class="text-button" type="button" data-cancel-review>Cancel</button></div><p class="form-feedback" role="status"></p></form>';
      const form=detail.querySelector('form'),feedback=form.querySelector('.form-feedback');
      async function decide(action,body,button){
        if(busy)return;
        const record=choices.find(e=>e.employee_id===body.employee_id);
        if(!confirm(action==='approve'?'Approve '+registration.email+' and link it to '+body.employee_id+(record?' ('+record.fname+' '+record.lname+', '+record.position+')':'')+'? They will sign in with that record’s permissions.':'Reject the request from '+registration.email+'? This decision is final.'))return;
        busy=true;setBusy(button,true,'Saving decision…');host.querySelectorAll('button,select').forEach(e=>{e.disabled=true;});
        try{const result=await api('/employee-registrations/'+registration.registration_id+'/'+action,{method:'POST',body:JSON.stringify(body)});if(!disposed){await load();showStatus(host.querySelector('[data-review-feedback]'),'success','Registration '+result.registration.state+'.');}}
        catch(error){if(!disposed){if(error.status===403)onAccessDenied();else showStatus(feedback,'error',error.message);}}
        finally{busy=false;setBusy(button,false);host.querySelectorAll('button,select').forEach(e=>{e.disabled=false;});host.querySelectorAll('option[data-locked]').forEach(e=>{e.disabled=true;});}
      }
      form.querySelectorAll('option[disabled]').forEach(e=>{e.dataset.locked='true';});
      form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();const id=form.elements.employee_id.value;if(!id){showStatus(feedback,'error','Select the employee record that belongs to this person.');form.elements.employee_id.focus();return;}void decide('approve',{employee_id:id},form.querySelector('[type="submit"]'));});
      form.querySelector('[data-reject-registration]').addEventListener('click',event=>void decide('reject',{},event.target));
      form.querySelector('[data-cancel-review]').addEventListener('click',()=>{if(!busy)detail.innerHTML='';});
      form.elements.employee_id.focus();
    }catch(error){if(!disposed&&ticket===version){if(error.status===403)onAccessDenied();else renderError(detail,error.message,()=>review(registration));}}
  }
  void load();return()=>{disposed=true;version++;};
}

import {escapeHtml as esc,showStatus,setBusy,renderError} from './ui.js';
export const invitationLabels={sending:'Pending',sent:'Awaiting acceptance',reconcile:'Requires reconciliation',failed:'Failed',accepted:'Accepted',revoked:'Revoked',expired:'Expired'};
export const validInvitationEmail=value=>typeof value==='string' && value.trim().length<=254 && /^[\x21-\x7e]+$/.test(value.trim()) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
export function invitationDraft(storage,key,email,newId=()=>crypto.randomUUID()) {
  const saved=storage.getItem(key);
  if(saved){
    const draft=JSON.parse(saved);
    if(typeof draft.key!=='string' || typeof draft.email!=='string')throw new Error('The pending request needs private review.');
    return draft;
  }
  const draft={email:email.trim().toLowerCase(),key:newId()};
  storage.setItem(key,JSON.stringify(draft));return draft;
}
export function mountEmployeeInvitations(host,api,employee,managerId,{storage=window.sessionStorage,confirm=message=>window.confirm(message)}={}) {
  let disposed=false,busy=false,version=0;
  const key='eggtrack.invitation-draft.'+managerId+'.'+employee.employee_id;
  function status(text,kind='status'){showStatus(host.querySelector('[data-invitation-feedback]'),kind,text);}
  async function load(note=''){
    const ticket=++version;
    host.innerHTML='<p role="status">Checking invitation availability…</p>';
    try{
      const capability=await api('/employee-invitations/capabilities');
      if(disposed || ticket!==version)return;
      if(capability.enabled!==true){host.innerHTML='<p class="helper">Employee invitations are disabled. Employee records can still be created and corrected.</p>';return;}
      const state=await api('/employees/'+encodeURIComponent(employee.employee_id)+'/invitations');
      if(disposed || ticket!==version)return;
      let draft=null,storageAvailable=true;
      try{const saved=storage.getItem(key);if(saved)draft=JSON.parse(saved);}catch{storageAvailable=false;}
      const job=state.invitation;
      const reason={INACTIVE_EMPLOYEE:'Activate the employee record before requesting an invitation.',ALREADY_LINKED:'The backend reports an existing employee-account link.',DELIVERY_LIMIT:'The delivery limit has been reached. Review the request later.',OPEN_INVITATION:'Review the existing invitation before starting another request.'}[state.reason] || '';
      host.innerHTML=`<p class="helper">${esc(reason)}</p>${job?`<p>Invitation status: <strong>${esc(invitationLabels[job.state] || job.state)}</strong></p><p class="helper">Expires ${esc(new Date(job.expires_at).toLocaleString())}.</p>`:'<p class="helper">No invitation request is recorded for this employee.</p>'}<p data-invitation-feedback class="form-feedback" role="status"></p>
        ${storageAvailable && (state.can_request || draft)?`<form id="employee-invitation-form" novalidate><div class="field"><label for="employee-invitation-email">Invitation email</label><input id="employee-invitation-email" name="email" type="email" autocomplete="off" maxlength="254" value="${esc(draft?.email)}" ${draft?'readonly':''} aria-describedby="invitation-email-error" required><p id="invitation-email-error" class="field-error"></p></div><button class="button primary" type="submit">${draft?'Check same request again':'Request invitation'}</button></form>`:''}
        ${!storageAvailable?'<p role="alert">Tab storage is unavailable. Invitation requests are unavailable until it is restored.</p>':''}
        <div class="inline-actions"><button class="button secondary" type="button" data-invitation-action="refresh">Refresh status</button>${job&&state.actions.revoke?'<button class="button secondary" type="button" data-invitation-action="revoke">Revoke invitation</button>':''}${job&&state.actions.retry?'<button class="button secondary" type="button" data-invitation-action="retry">Retry failed delivery</button>':''}${job&&state.actions.reconcile?'<button class="button secondary" type="button" data-invitation-action="reconcile">Check delivery status</button>':''}</div>`;
      if(note)status(note,'success');
      const form=host.querySelector('form');
      form?.addEventListener('submit',async event=>{
        event.preventDefault();event.stopPropagation();if(busy)return;
        const email=form.elements.email.value;
        if(!validInvitationEmail(email)){form.querySelector('.field-error').textContent='Enter a valid email address of up to 254 characters.';form.elements.email.setAttribute('aria-invalid','true');form.elements.email.focus();return;}
        let pending;
        try{pending=invitationDraft(storage,key,email);}catch{status('The request cannot be stored safely. Restore tab storage before trying again.','error');return;}
        busy=true;const button=form.querySelector('button');setBusy(button,true,'Checking…');form.elements.email.readOnly=true;
        try{
          const result=await api('/employees/'+encodeURIComponent(employee.employee_id)+'/invitations',{method:'POST',headers:{'Idempotency-Key':pending.key},body:JSON.stringify({email:pending.email})});
          storage.removeItem(key);
          if(!disposed)await load('Request recorded. Status: '+(invitationLabels[result.invitation.state] || result.invitation.state)+'.');
        }catch(error){
          if(error.status===400){storage.removeItem(key);form.elements.email.readOnly=false;}
          if(!disposed)status(error.message+(error.status===0 || error.status>=500?' Use the same request again to check its outcome.':''),'error');
          button.dataset.idleLabel='Check same request again';
        }finally{busy=false;setBusy(button,false);}
      });
      for(const button of host.querySelectorAll('[data-invitation-action]'))button.addEventListener('click',async()=>{
        if(busy)return;
        const action=button.dataset.invitationAction;
        if(action==='revoke'&&!confirm('Revoke this employee invitation? It will no longer be accepted by EggTrack.'))return;
        busy=true;host.querySelectorAll('button').forEach(b=>{b.disabled=true;});
        try{if(action!=='refresh')await api('/employee-invitations/'+job.invitation_id+'/'+action,{method:'POST',body:'{}'});if(!disposed)await load(action==='refresh'?'Status refreshed.':'Invitation status updated.');}
        catch(error){if(!disposed)status(error.message,'error');}
        finally{busy=false;host.querySelectorAll('button').forEach(b=>{b.disabled=false;});}
      });
    }catch(error){if(!disposed&&ticket===version)renderError(host,error.message,()=>load());}
  }
  void load();return ()=>{disposed=true;version++;};
}

import {escapeHtml as esc,setBusy,showStatus} from './ui.js';
export function setupPasswordError(password,confirmation) {
  if(password.length<8)return 'Use at least 8 characters for the new password.';
  if(password!==confirmation)return 'The passwords must match.';
  return '';
}
export function mountInvitationSetup(root,{auth,api,callback,onAccepted}) {
  let busy=false,disposed=false,passwordRequired=true,passwordUpdated=false,identity=null;
  root.innerHTML='<main class="login-page"><section class="login-card"><div class="login-brand"><span class="brand">EggTrack</span><p>Employee account setup</p></div><h1>Employee invitation</h1><div data-setup-content></div></section></main>';
  const content=root.querySelector('[data-setup-content]');
  function failure(message){
    content.innerHTML='<p role="alert">'+esc(message)+'</p><button class="button secondary" type="button" data-use-account>Sign in with an existing account</button><p><a href="/index.html">Return to sign in</a></p>';
    content.querySelector('button').addEventListener('click',async()=>{
      try{const result=await auth?.signOut({scope:'local'});if(result?.error)throw result.error;if(!disposed)signIn();}
      catch{if(!disposed)failure('Sign-out could not be completed. Try again before changing accounts.');}
    });
  }
  function signIn(){
    content.innerHTML='<p class="helper">Use the account that received this invitation.</p><form id="invitation-signin" novalidate><div class="field"><label for="invitation-signin-email">Email</label><input id="invitation-signin-email" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="invitation-signin-password">Password</label><input id="invitation-signin-password" name="password" type="password" autocomplete="current-password" required></div><p class="form-feedback" role="status"></p><button class="button primary" type="submit">Sign in to review invitation</button></form>';
    content.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();if(busy)return;
      const form=event.target,feedback=form.querySelector('.form-feedback'),button=form.querySelector('button');
      const data=Object.fromEntries(new FormData(form));
      if(!data.email.trim() || !data.password){showStatus(feedback,'error','Enter your email and password.');return;}
      busy=true;setBusy(button,true,'Signing in…');
      try{
        const {error}=await auth.signInWithPassword({email:data.email.trim(),password:data.password});
        form.elements.password.value='';
        if(error)throw new Error('Sign-in failed. Check the account privately and try again.');
        passwordRequired=false;await review();
      }catch(error){if(!disposed)showStatus(feedback,'error',error.message);}
      finally{busy=false;setBusy(button,false);}
    });
  }
  async function review(){
    content.innerHTML='<p role="status">Verifying your invitation…</p>';
    try{
      const result=await api('/employee-invitations/'+callback.id+'/acceptance');
      if(disposed)return;
      content.innerHTML='<p class="helper">Your identity is eligible for employee '+esc(result.invitation.employee_id)+'. Your employee record determines your permissions.</p><form id="invitation-setup" novalidate>'+
        (passwordRequired?'<div class="field"><label for="setup-password">New password</label><input id="setup-password" name="password" type="password" autocomplete="new-password" aria-describedby="setup-password-hint" required><p class="field-hint" id="setup-password-hint">At least 8 characters. Additional Supabase password rules may apply.</p></div><div class="field"><label for="setup-confirm">Confirm new password</label><input id="setup-confirm" name="confirmation" type="password" autocomplete="new-password" required></div>':'<p class="helper">Your existing password will continue to work.</p>')+
        '<p class="form-feedback" role="status"></p><button class="button primary" type="submit">Complete employee setup</button></form><p><a href="/index.html">Return to sign in</a></p>';
      content.querySelector('form').addEventListener('submit',async event=>{
        event.preventDefault();event.stopPropagation();if(busy)return;
        const form=event.target,feedback=form.querySelector('.form-feedback'),button=form.querySelector('button');
        const data=Object.fromEntries(new FormData(form));
        if(passwordRequired&&!passwordUpdated){
          const error=setupPasswordError(data.password || '',data.confirmation || '');
          if(error){showStatus(feedback,'error',error);return;}
        }
        busy=true;setBusy(button,true,'Completing setup…');
        try{
          await api('/employee-invitations/'+callback.id+'/acceptance');
          if(passwordRequired&&!passwordUpdated){
            const {error}=await auth.updateUser({password:data.password});
            form.elements.password.value='';form.elements.confirmation.value='';
            if(error)throw new Error('Password update failed. Check the password requirements and try again.');
            passwordUpdated=true;
            for(const field of form.querySelectorAll('input')){field.disabled=true;field.required=false;}
          }
          await api('/employee-invitations/'+callback.id+'/accept',{method:'POST',body:'{}'});
          identity=(await api('/users/me')).employee;
          if(disposed)return;
          content.innerHTML='<p role="status">Employee account setup is complete. Signed in as '+esc(identity.fname)+' '+esc(identity.lname)+' ('+esc(identity.position)+').</p><button class="button primary" type="button">Open EggTrack</button>';
          content.querySelector('button').addEventListener('click',()=>onAccepted(identity));
        }catch(error){
          if(!disposed)showStatus(feedback,'error',(passwordUpdated?'Password saved. ':'')+error.message+' If linking could not be confirmed, refresh the page or sign in again.');
        }finally{busy=false;setBusy(button,false);}
      });
    }catch(error){if(!disposed)failure(error.status===404?'Employee invitations are unavailable. Contact the farm manager.':error.message);}
  }
  async function start(){
    if(!auth || callback.error){failure('This invitation link is invalid or expired. Ask the farm manager for help.');return;}
    content.innerHTML='<p role="status">Checking invitation session…</p>';
    try{
      let result;
      if(callback.tokens)result=await auth.setSession(callback.tokens);
      else if(callback.code)result=await auth.exchangeCodeForSession(callback.code);
      else result=await auth.getSession();
      delete callback.tokens;delete callback.code;
      if(result.error)throw new Error('This invitation link is invalid or expired. Ask the farm manager for help.');
      if(!result.data?.session){signIn();return;}
      await review();
    }catch{if(!disposed)failure('This invitation link is invalid or expired. Ask the farm manager for help.');}
    finally{delete callback.tokens;delete callback.code;}
  }
  void start();
  return ()=>{disposed=true;};
}

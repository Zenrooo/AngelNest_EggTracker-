import {escapeHtml as esc,setBusy,showStatus} from './ui.js';
import {authLayout,showFieldErrors,clearFieldErrorsOnInput} from './auth-layout.js';
import {button,passwordField,textField} from './components.js';
import {brand} from './config/brand.js';
// Brand panel facts about the existing invitation flow (no marketing claims).
const INVITATION_POINTS=['Use the email address the invitation was sent to.','The invitation links this login to one employee record.','Your permissions come from that record\u2019s position.'];
export function setupPasswordError(password,confirmation) {
  if(password.length<8)return 'Use at least 8 characters for the new password.';
  if(password!==confirmation)return 'The passwords must match.';
  return '';
}
export function mountInvitationSetup(root,{auth,api,callback,onAccepted}) {
  let busy=false,disposed=false,passwordRequired=true,passwordUpdated=false,identity=null;
  root.innerHTML='<div class="emp-auth">'+authLayout({title:'Create Employee Account',titleId:'invitation-title',lead:'Finish the employee invitation from the Farm Manager.',tagline:`Staff tools for ${brand.name}.`,points:INVITATION_POINTS,
    back:{href:'/signin.html',label:'Back to sign in'},body:'<div class="emp-auth__content" data-setup-content></div>'})+'</div>';
  const content=root.querySelector('[data-setup-content]');
  function failure(message){
    content.innerHTML='<p role="alert">'+esc(message)+'</p>'+button({label:'Sign in with an existing account',variant:'secondary',attrs:{'data-use-account':true}})+'<p class="auth__note"><a href="/index.html">Return to sign in</a></p>';
    content.querySelector('button').addEventListener('click',async()=>{
      try{const result=await auth?.signOut({scope:'local'});if(result?.error)throw result.error;if(!disposed)signIn();}
      catch{if(!disposed)failure('Sign-out could not be completed. Try again before changing accounts.');}
    });
  }
  function signIn(){
    content.innerHTML='<p class="auth__note">Use the account that received this invitation.</p><form id="invitation-signin" class="auth-form" novalidate>'+
      textField({id:'invitation-signin-email',name:'email',label:'Email',type:'email',required:true,attrs:{autocomplete:'username'}})+
      passwordField({id:'invitation-signin-password',name:'password',label:'Password',autocomplete:'current-password'})+
      '<p class="form-feedback" role="status"></p>'+button({label:'Sign in to review invitation',type:'submit',block:true})+'</form>';
    clearFieldErrorsOnInput(content.querySelector('form'));
    content.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();if(busy)return;
      const form=event.target,feedback=form.querySelector('.form-feedback'),button=form.querySelector('[type="submit"]');
      const data=Object.fromEntries(new FormData(form));
      const invalid=showFieldErrors(form,{...(!data.email.trim()?{email:'Enter your email address.'}:{}),...(!data.password?{password:'Enter your password.'}:{})});
      if(!data.email.trim() || !data.password){showStatus(feedback,'error','Enter your email and password.');invalid?.focus();return;}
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
    content.innerHTML='<p class="auth__note" role="status">Verifying your invitation…</p>';
    try{
      const result=await api('/employee-invitations/'+callback.id+'/acceptance');
      if(disposed)return;
      content.innerHTML='<p class="emp-auth__status" role="status">Your identity is eligible for employee '+esc(result.invitation.employee_id)+'. Your employee record determines your permissions.</p><form id="invitation-setup" class="auth-form" novalidate>'+
        (passwordRequired?passwordField({id:'setup-password',name:'password',label:'New password',autocomplete:'new-password',hint:'At least 8 characters. Additional Supabase password rules may apply.'})+passwordField({id:'setup-confirm',name:'confirmation',label:'Confirm new password',autocomplete:'new-password'}):'<p class="auth__note">Your existing password will continue to work.</p>')+
        '<p class="form-feedback" role="status"></p>'+button({label:'Complete employee setup',type:'submit',block:true})+'</form><p class="auth__note"><a href="/index.html">Return to sign in</a></p>';
      clearFieldErrorsOnInput(content.querySelector('form'));
      content.querySelector('form').addEventListener('submit',async event=>{
        event.preventDefault();event.stopPropagation();if(busy)return;
        const form=event.target,feedback=form.querySelector('.form-feedback'),button=form.querySelector('[type="submit"]');
        const data=Object.fromEntries(new FormData(form));
        if(passwordRequired&&!passwordUpdated){
          const error=setupPasswordError(data.password || '',data.confirmation || '');
          // Inline wording differs from the message above the button, which stays as it was.
          const invalid=showFieldErrors(form,error?((data.password||'').length<8?{password:'Choose a password with 8 or more characters.'}:{confirmation:'This does not match the new password.'}):{});
          if(error){showStatus(feedback,'error',error);invalid?.focus();return;}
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
          content.innerHTML='<p class="emp-auth__status" data-state="approved" role="status">Employee account setup is complete. Signed in as '+esc(identity.fname)+' '+esc(identity.lname)+' ('+esc(identity.position)+').</p>'+button({label:'Open EggTrack',block:true});
          content.querySelector('button').addEventListener('click',()=>onAccepted(identity));
        }catch(error){
          if(!disposed)showStatus(feedback,'error',(passwordUpdated?'Password saved. ':'')+error.message+' If linking could not be confirmed, refresh the page or sign in again.');
        }finally{busy=false;setBusy(button,false);}
      });
    }catch(error){if(!disposed)failure(error.status===404?'Employee invitations are unavailable. Contact the farm manager.':error.message);}
  }
  async function start(){
    if(!auth || callback.error){failure('This invitation link is invalid or expired. Ask the farm manager for help.');return;}
    content.innerHTML='<p class="auth__note" role="status">Checking invitation session…</p>';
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

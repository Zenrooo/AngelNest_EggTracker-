import {escapeHtml as esc,showStatus,setBusy} from './ui.js';
import {validInvitationEmail} from './invitations.js';
import {setupPasswordError} from './invitation-setup.js';
import {apiBase} from './api-base.js';
import {signupCallbackUrl} from './callback-config.js';
export function registrationNameErrors(data){
  const errors={};
  for(const field of ['fname','lname'])if(typeof data[field]!=='string'||![...data[field].trim()].length||[...data[field].trim()].length>20||/[\u0000-\u001f\u007f]/.test(data[field]))errors[field]='Enter 1 to 20 characters without control characters.';
  return errors;
}
export function registrationErrors(data){
  const errors=registrationNameErrors(data);
  if(!validInvitationEmail(data.email))errors.email='Enter a valid email address of up to 254 characters.';
  const password=setupPasswordError(data.password||'',data.confirmation||'');if(password)errors.confirmation=password;
  return errors;
}
export async function registrationCapability(fetcher=fetch,base=apiBase){
  try{const response=await fetcher(base+'/api/registration/capabilities',{signal:AbortSignal.timeout(10000)});return response.ok&&(await response.json()).enabled===true;}catch{return false;}
}
const nameFields=(data={})=>['fname','lname'].map((name,i)=>`<div class="field"><label for="register-${name}">${i?'Last':'First'} name</label><input id="register-${name}" name="${name}" value="${esc(data[name])}" autocomplete="${i?'family':'given'}-name" maxlength="20" required></div>`).join('');
export function mountRegistration(root,{auth,api,callback=null,mode='signup',onAuthorized,onExit,fetcher=fetch}){
  let disposed=false,busy=false,version=0;
  root.innerHTML='<main class="login-page"><section class="login-card"><div class="login-brand"><span class="brand">EggTrack</span><p>Employee registration</p></div><div data-registration-content></div><button class="text-button" type="button" data-registration-exit>Return to sign in</button></section></main>';
  const content=root.querySelector('[data-registration-content]');
  root.querySelector('[data-registration-exit]').addEventListener('click',async()=>{
    if(busy)return;
    try{const result=await auth?.signOut({scope:'local'});if(result?.error)throw result.error;if(!disposed)onExit();}
    catch{content.innerHTML='<p role="alert">Sign-out failed. Try again before changing accounts.</p>';}
  });
  function signup(){
    content.innerHTML='<h1>Create Account</h1><p class="helper">Verify your email, then request access. A Farm Manager must approve your employee account.</p><form id="registration-form" novalidate>'+nameFields()+
      '<div class="field"><label for="register-email">Email address</label><input id="register-email" name="email" type="email" maxlength="254" autocomplete="username" required></div><div class="field"><label for="register-password">Password</label><input id="register-password" name="password" type="password" autocomplete="new-password" required></div><div class="field"><label for="register-confirmation">Confirm password</label><input id="register-confirmation" name="confirmation" type="password" autocomplete="new-password" required></div><p class="form-feedback" role="status"></p><button class="button primary" type="submit">Create Account</button></form>';
    content.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();if(busy)return;
      const form=event.target,data=Object.fromEntries(new FormData(form)),errors=registrationErrors(data),feedback=form.querySelector('.form-feedback');
      for(const field of form.querySelectorAll('input'))field.setAttribute('aria-invalid',String(Boolean(errors[field.name])));
      if(Object.keys(errors).length){showStatus(feedback,'error',Object.values(errors)[0]);form.elements[Object.keys(errors)[0]].focus();return;}
      busy=true;const button=form.querySelector('button');setBusy(button,true,'Creating account…');
      try{
        // Recheck availability immediately before contacting Auth. No backend passwords.
        if(!await registrationCapability(fetcher))throw Error('Employee registration is currently unavailable.');
        const {error}=await auth.signUp({email:data.email.trim(),password:data.password,options:{
          emailRedirectTo:signupCallbackUrl(window.location.origin,import.meta.env?.VITE_APP_ORIGIN,import.meta.env?.MODE==='staging'),data:{fname:data.fname.trim(),lname:data.lname.trim()}}});
        form.elements.password.value='';form.elements.confirmation.value='';
        if(error&&!['user_already_exists','email_exists'].includes(error.code))throw Error(error.status===429?'Too many registration attempts. Wait and try again later.':'Registration could not be completed. Try again later or contact the farm administrator.');
        await auth.signOut({scope:'local'});
        if(!disposed)content.innerHTML='<h1>Email verification required</h1><p role="status">Check your inbox (and spam folder) for a verification link. Open it in this browser to request employee access, or verify and then sign in from the staff page. Creating an account does not grant farm access until the Farm Manager approves it.</p>';
      }catch(error){if(!disposed)showStatus(feedback,'error',error.message?.startsWith('VITE_APP_ORIGIN')||error.message?.startsWith('This application is running')||error.message?.startsWith('Authentication requires')||['Employee registration is currently unavailable.','Too many registration attempts. Wait and try again later.','Registration could not be completed. Try again later or contact the farm administrator.'].includes(error.message)?error.message:'Registration could not be completed. Try again later or contact the farm administrator.');}
      finally{form.elements.password.value='';form.elements.confirmation.value='';busy=false;setBusy(button,false);}
    });
  }
  async function status(){
    const ticket=++version;content.innerHTML='<h1>Employee access</h1><p role="status">Checking registration status…</p>';
    try{
      const result=await api('/registration-requests/me');if(disposed||ticket!==version)return;
      if(result.linked){
        try{const identity=(await api('/users/me')).employee;if(!disposed)onAuthorized(identity);}
        catch(error){if(!disposed)content.innerHTML='<h1>Employee access unavailable</h1><p role="alert">'+(error.code==='EMPLOYEE_INACTIVE'?'Your account is linked to an employee record that is inactive. Contact the Farm Manager.':'Your linked employee access is unavailable. Contact the Farm Manager.')+'</p>';}
        return;
      }
      if(result.customer){
        content.innerHTML='<h1>Customer account</h1><p role="status">This email is registered as a customer account, so it cannot request staff access. Use <a href="/customer.html">Customer sign in</a>, or register a different email for staff access.</p>';
        return;
      }
      const registration=result.registration;
      if(registration){
        const [heading,message,detail]={pending:['Pending manager approval','Your registration is awaiting approval from the Farm Manager.','The Farm Manager will confirm your identity and link this account to your employee record. Your role comes from that record.'],approved:['Approved','Your registration was approved.','Select Check approval status to open EggTrack. If access still fails, contact the Farm Manager.'],rejected:['Request rejected','Your registration was rejected. Contact the Farm Manager for assistance.','']}[registration.state]||['Employee access','Your registration status is unavailable.',''];
        content.innerHTML='<h1>'+esc(heading)+'</h1><p role="status">'+esc(message)+'</p>'+(detail?'<p class="helper">'+esc(detail)+'</p>':'')+'<p class="helper">Request from '+esc(registration.fname+' '+registration.lname)+' ('+esc(registration.email)+').</p><button class="button secondary" type="button" data-check-registration>Check approval status</button>';
        content.querySelector('[data-check-registration]').addEventListener('click',()=>void status());return;
      }
      const {data,error}=await auth.getUser();if(error)throw Error('Your session could not be verified. Sign in again.');
      if(disposed||ticket!==version)return;
      content.innerHTML='<h1>Request employee access</h1><p class="helper">Your verified email identifies this request. Names are provided for manager review and grant no permissions.</p><form id="registration-request" novalidate>'+nameFields(data.user?.user_metadata)+
        '<p class="form-feedback" role="status"></p><button class="button primary" type="submit">Request employee access</button></form>';
      content.querySelector('form').addEventListener('submit',async event=>{
        event.preventDefault();event.stopPropagation();if(busy)return;
        const form=event.target,data=Object.fromEntries(new FormData(form)),feedback=form.querySelector('.form-feedback');
        const errors=registrationNameErrors(data);
        if(Object.keys(errors).length){showStatus(feedback,'error',Object.values(errors)[0]);return;}
        busy=true;const button=form.querySelector('button');setBusy(button,true,'Requesting access…');
        try{await api('/registration-requests',{method:'POST',body:JSON.stringify({fname:data.fname.trim(),lname:data.lname.trim()})});if(!disposed)await status();}
        catch(error){if(!disposed)showStatus(feedback,'error',error.message);}
        finally{busy=false;setBusy(button,false);}
      });
    }catch(error){if(!disposed&&ticket===version){content.innerHTML='<h1>'+(error.code==='EMAIL_VERIFICATION_REQUIRED'?'Email verification required':'Employee access')+'</h1><p role="alert">'+esc(error.code==='EMAIL_VERIFICATION_REQUIRED'?'Verify your email using the link we sent, then sign in again before requesting access.':error.message)+'</p><button class="button secondary" type="button">Try again</button>';content.querySelector('button').addEventListener('click',()=>void status());}}
  }
  async function start(){
    content.innerHTML='<p role="status">Checking registration availability…</p>';
    if(!await registrationCapability(fetcher)){if(callback){delete callback.tokens;delete callback.code;}if(!disposed)content.innerHTML='<h1>Create Account</h1><p role="status">Employee registration is disabled. Ask the farm administrator for access.</p>';return;}
    if(disposed)return;
    if(!auth){content.innerHTML='<p role="alert">Sign-in configuration is unavailable. Contact the farm administrator.</p>';return;}
    try{
      if(callback){
        if(callback.error)throw Error('This verification link is invalid or expired. Return to sign in or contact the farm administrator.');
        let result;
        if(callback.tokens)result=await auth.setSession(callback.tokens);
        else if(callback.code)result=await auth.exchangeCodeForSession(callback.code);
        else result=await auth.getSession();
        delete callback.tokens;delete callback.code;
        if(result.error||!result.data?.session)throw Error('This verification link is invalid or expired. Return to sign in after verifying your email.');
        await status();
      }else if(mode==='pending')await status();else signup();
    }catch{if(!disposed)content.innerHTML='<h1>Email verification</h1><p role="alert">This verification link is invalid or expired, or the service is unavailable. Return to sign in or contact the farm administrator.</p>';}
    finally{if(callback){delete callback.tokens;delete callback.code;}}
  }
  void start();return()=>{disposed=true;version++;if(callback){delete callback.tokens;delete callback.code;}};
}

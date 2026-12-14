import {escapeHtml as esc,showStatus,setBusy} from './ui.js';
import {validInvitationEmail} from './invitations.js';
import {setupPasswordError} from './invitation-setup.js';
import {apiBase} from './api-base.js';
import {signupCallbackUrl} from './callback-config.js';
import {authLayout,showFieldErrors,clearFieldErrorsOnInput} from './auth-layout.js';
import {button,passwordField,textField} from './components.js';
import {brand} from './config/brand.js';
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
const nameFields=(data={})=>['fname','lname'].map((name,i)=>textField({id:`register-${name}`,name,label:`${i?'Last':'First'} name`,value:data[name]??'',required:true,attrs:{autocomplete:`${i?'family':'given'}-name`,maxlength:20}})).join('');
// Brand panel facts about the existing approval flow (no marketing claims).
const EMPLOYEE_POINTS=['Verify your email address first.','Request access with your name. A request grants no permissions by itself.','The Farm Manager approves it and links your employee record. Your role comes from that record.'];
// Inline messages under the fields. The message above the button keeps the existing wording.
function inlineErrors(form,errors){
  const messages={};
  if(errors.fname)messages.fname='Enter your first name, up to 20 characters.';
  if(errors.lname)messages.lname='Enter your last name, up to 20 characters.';
  if(errors.email)messages.email='Enter a valid email address.';
  if(errors.confirmation){
    if((form.elements.password?.value||'').length<8)messages.password='Choose a password with 8 or more characters.';
    else messages.confirmation='This does not match the password above.';
  }
  return showFieldErrors(form,messages);
}
export function mountRegistration(root,{auth,api,callback=null,mode='signup',onAuthorized,onExit,fetcher=fetch}){
  let disposed=false,busy=false,version=0;
  root.innerHTML='<div class="emp-auth">'+authLayout({title:'Create Employee Account',titleId:'registration-title',tagline:`Staff tools for ${brand.name}.`,points:EMPLOYEE_POINTS,
    back:{href:'/signin.html',label:'Back to sign in'},body:'<div class="emp-auth__content" data-registration-content></div>',
    footer:'<p><button class="auth__link-btn" type="button" data-registration-exit>Return to sign in</button></p>'})+'</div>';
  const content=root.querySelector('[data-registration-content]'),title=root.querySelector('#registration-title');
  // Each step sets the page heading and its content (the headings are the existing ones).
  const view=(heading,html)=>{title.textContent=heading;content.innerHTML=html;};
  // Status screens are shown to a signed-in user, so the footer says it signs out. Same sign-out handler on every screen.
  const exit=root.querySelector('[data-registration-exit]'),exitLabel=label=>{exit.textContent=label;};
  exit.addEventListener('click',async()=>{
    if(busy)return;
    try{const result=await auth?.signOut({scope:'local'});if(result?.error)throw result.error;if(!disposed)onExit();}
    catch{content.innerHTML='<p role="alert">Sign-out failed. Try again before changing accounts.</p>';}
  });
  function signup(){
    view('Create Employee Account','<p class="auth__note">Verify your email, then request access. A Farm Manager must approve your employee account.</p><form id="registration-form" class="auth-form" novalidate>'+nameFields()+
      textField({id:'register-email',name:'email',label:'Email address',type:'email',required:true,attrs:{maxlength:254,autocomplete:'username'}})+
      passwordField({id:'register-password',name:'password',label:'Password',autocomplete:'new-password',hint:'At least 8 characters.'})+
      passwordField({id:'register-confirmation',name:'confirmation',label:'Confirm password',autocomplete:'new-password'})+
      '<p class="form-feedback" role="status"></p>'+button({label:'Create Account',type:'submit',block:true})+'</form>');
    clearFieldErrorsOnInput(content.querySelector('form'));
    content.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();if(busy)return;
      const form=event.target,data=Object.fromEntries(new FormData(form)),errors=registrationErrors(data),feedback=form.querySelector('.form-feedback');
      const invalid=inlineErrors(form,errors);
      if(Object.keys(errors).length){showStatus(feedback,'error',Object.values(errors)[0]);(invalid||form.elements[Object.keys(errors)[0]]).focus();return;}
      showStatus(feedback,'status','');
      busy=true;const button=form.querySelector('[type="submit"]');setBusy(button,true,'Creating account…');
      try{
        // Recheck availability immediately before contacting Auth. No backend passwords.
        if(!await registrationCapability(fetcher))throw Error('Employee registration is currently unavailable.');
        const {error}=await auth.signUp({email:data.email.trim(),password:data.password,options:{
          emailRedirectTo:signupCallbackUrl(window.location.origin,import.meta.env?.VITE_APP_ORIGIN,import.meta.env?.MODE==='staging'),data:{fname:data.fname.trim(),lname:data.lname.trim()}}});
        form.elements.password.value='';form.elements.confirmation.value='';
        if(error&&!['user_already_exists','email_exists'].includes(error.code))throw Error(error.status===429?'Too many registration attempts. Wait and try again later.':'Registration could not be completed. Try again later or contact the farm administrator.');
        await auth.signOut({scope:'local'});
        if(!disposed)view('Email verification required','<p class="emp-auth__status" role="status">If this email isn\'t already registered, we sent a verification link. Employee accounts need a different email from any customer account. If nothing arrives, ask the Farm Manager.</p>');
      }catch(error){if(!disposed)showStatus(feedback,'error',error.message?.startsWith('VITE_APP_ORIGIN')||error.message?.startsWith('This application is running')||error.message?.startsWith('Authentication requires')||['Employee registration is currently unavailable.','Too many registration attempts. Wait and try again later.','Registration could not be completed. Try again later or contact the farm administrator.'].includes(error.message)?error.message:'Registration could not be completed. Try again later or contact the farm administrator.');}
      finally{form.elements.password.value='';form.elements.confirmation.value='';busy=false;setBusy(button,false);}
    });
  }
  async function status(){
    const ticket=++version;exitLabel('Sign out and return');view('Employee access','<p class="auth__note" role="status">Checking registration status…</p>');
    try{
      const result=await api('/registration-requests/me');if(disposed||ticket!==version)return;
      if(result.linked){
        try{const identity=(await api('/users/me')).employee;if(!disposed)onAuthorized(identity);}
        catch(error){if(!disposed)view('Employee access unavailable','<p role="alert">'+(error.code==='EMPLOYEE_INACTIVE'?'Your account is linked to an employee record that is inactive. Contact the Farm Manager.':'Your linked employee access is unavailable. Contact the Farm Manager.')+'</p>');}
        return;
      }
      if(result.customer){
        view('Customer account','<p class="emp-auth__status" role="status">This email is registered as a customer account, so it cannot request staff access. Use <a href="/customer.html">Customer sign in</a>, or register a different email for staff access.</p>');
        return;
      }
      const registration=result.registration;
      if(registration){
        const [heading,message,detail]={pending:['Pending manager approval','Your registration is awaiting approval from the Farm Manager.','The Farm Manager will confirm your identity and link this account to your employee record. Your role comes from that record.'],approved:['Approved','Your registration was approved.','Select Check approval status to open EggTrack. If access still fails, contact the Farm Manager.'],rejected:['Request rejected','Your registration was rejected. Contact the Farm Manager for assistance.','']}[registration.state]||['Employee access','Your registration status is unavailable.',''];
        view(heading,'<p class="emp-auth__status" data-state="'+esc(registration.state)+'" role="status">'+esc(message)+'</p>'+(detail?'<p class="auth__note">'+esc(detail)+'</p>':'')+'<p class="auth__note">Request from '+esc(registration.fname+' '+registration.lname)+' ('+esc(registration.email)+').</p>'+button({label:'Check approval status',variant:'secondary',attrs:{'data-check-registration':true}}));
        content.querySelector('[data-check-registration]').addEventListener('click',()=>void status());return;
      }
      const {data,error}=await auth.getUser();if(error)throw Error('Your session could not be verified. Sign in again.');
      if(disposed||ticket!==version)return;
      view('Request employee access','<p class="auth__note">Your verified email identifies this request. Names are provided for manager review and grant no permissions.</p><form id="registration-request" class="auth-form" novalidate>'+nameFields(data.user?.user_metadata)+
        '<p class="form-feedback" role="status"></p>'+button({label:'Request employee access',type:'submit',block:true})+'</form>');
      clearFieldErrorsOnInput(content.querySelector('form'));
      content.querySelector('form').addEventListener('submit',async event=>{
        event.preventDefault();event.stopPropagation();if(busy)return;
        const form=event.target,data=Object.fromEntries(new FormData(form)),feedback=form.querySelector('.form-feedback');
        const errors=registrationNameErrors(data);inlineErrors(form,errors);
        if(Object.keys(errors).length){showStatus(feedback,'error',Object.values(errors)[0]);return;}
        busy=true;const button=form.querySelector('[type="submit"]');setBusy(button,true,'Requesting access…');
        try{await api('/registration-requests',{method:'POST',body:JSON.stringify({fname:data.fname.trim(),lname:data.lname.trim()})});if(!disposed)await status();}
        catch(error){if(!disposed)showStatus(feedback,'error',error.message);}
        finally{busy=false;setBusy(button,false);}
      });
    }catch(error){if(!disposed&&ticket===version){view(error.code==='EMAIL_VERIFICATION_REQUIRED'?'Email verification required':'Employee access','<p role="alert">'+esc(error.code==='EMAIL_VERIFICATION_REQUIRED'?'Verify your email using the link we sent, then sign in again before requesting access.':error.message)+'</p>'+button({label:'Try again',variant:'secondary'}));content.querySelector('button').addEventListener('click',()=>void status());}}
  }
  async function start(){
    content.innerHTML='<p class="auth__note" role="status">Checking registration availability…</p>';
    if(!await registrationCapability(fetcher)){if(callback){delete callback.tokens;delete callback.code;}if(!disposed)view('Create Employee Account','<p class="emp-auth__status" role="status">Employee registration is disabled. Ask the farm administrator for access.</p>');return;}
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
    }catch{if(!disposed)view('Email verification','<p role="alert">This verification link is invalid or expired, or the service is unavailable. Return to sign in or contact the farm administrator.</p>');}
    finally{if(callback){delete callback.tokens;delete callback.code;}}
  }
  void start();return()=>{disposed=true;version++;if(callback){delete callback.tokens;delete callback.code;}};
}

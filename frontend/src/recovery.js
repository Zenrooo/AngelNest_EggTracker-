import './tokens.css';
import './components.css';
import './auth.css';
import {createClient} from '@supabase/supabase-js';
import {callbackOrigin} from './callback-config.js';
import {button,passwordField,textField,loadBrandFonts} from './components.js';
import {authLayout,showAuthMessage,liveValidation,validateForm} from './auth-layout.js';

const PORTAL_KEY='eggtrack-recovery-portal';
const url=new URL(location.href);
const hash=new URLSearchParams(url.hash.slice(1));
const query=url.searchParams;

// Which sign-in page the person came from. Not sensitive; only used to pick the return link.
function storedPortal(){try{return localStorage.getItem(PORTAL_KEY);}catch{return null;}}
function rememberPortal(value){try{if(value)localStorage.setItem(PORTAL_KEY,value);else localStorage.removeItem(PORTAL_KEY);}catch{/* Optional preference. */}}
const requested=query.get('for');
if(['staff','customer'].includes(requested))rememberPortal(requested);
const portal=['staff','customer'].includes(requested)?requested:storedPortal();

// Page layout (shared with the customer sign-in screens). #title, #recovery and #feedback are
// filled by the steps below; the footer links are hidden while a new password is being chosen.
loadBrandFonts();
document.querySelector('#recovery-app').innerHTML=authLayout({
  title:'Forgot password',titleId:'title',
  back:portal==='staff'?{href:'/index.html',label:'Back to staff sign in'}:{href:'/',label:'Back to shop'},
  body:'<div id="recovery" class="auth__actions"></div><div class="auth-message" id="feedback" role="status" aria-live="polite"></div>',
  footer:'<p id="recovery-links">Remembered your password? <a href="/customer.html">Customer sign in</a> · <a href="/index.html">Staff sign in</a></p>',
});
const root=document.querySelector('#recovery');
const title=document.querySelector('#title');
const feedback=document.querySelector('#feedback');
const links=document.querySelector('#recovery-links').closest('.auth__footer');
liveValidation(root);

// Supabase returns either implicit-flow tokens (default email template), a token_hash
// (optional custom template) or an error. Capture once, then scrub the address bar.
const callbackKeys=['access_token','refresh_token','token_hash','error','error_code','error_description','type'];
const isCallback=callbackKeys.some(key=>hash.has(key))||['error','error_code','code','token_hash'].some(key=>query.has(key));
const duplicated=callbackKeys.some(key=>hash.getAll(key).length>1);
let callback=null;
if(isCallback){
  const access=hash.get('access_token'),refresh=hash.get('refresh_token'),tokenHash=hash.get('token_hash')||query.get('token_hash');
  if(duplicated||hash.has('error')||hash.has('error_code')||query.has('error')||query.has('error_code'))
    callback={error:(hash.get('error_code')||query.get('error_code'))==='otp_expired'?'expired':'invalid'};
  else if(access||refresh){
    callback=access&&refresh&&hash.get('type')==='recovery'&&access.length<=8192&&refresh.length<=8192
      ?{tokens:{access_token:access,refresh_token:refresh}}:{error:'invalid'};
  }else if(tokenHash)callback=/^[a-zA-Z0-9_-]{32,256}$/.test(tokenHash)?{tokenHash}:{error:'invalid'};
  else callback={error:'invalid'};
}
history.replaceState(null,'',url.pathname);

const origin=callbackOrigin(location.origin,import.meta.env.VITE_APP_ORIGIN,import.meta.env.MODE==='staging');
const service=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
// A recovery session stays in memory only and never replaces a dashboard or storefront login.
const auth=service&&key&&createClient(service,key,{auth:{storageKey:'eggtrack-recovery',persistSession:false,detectSessionInUrl:false,autoRefreshToken:false,flowType:'implicit'}}).auth;

function say(kind,text){showAuthMessage(feedback,kind,text);}
function signInLinks(){
  const staff=button({label:'Staff sign in',href:'/index.html',variant:portal==='customer'?'secondary':'primary',block:true});
  const customer=button({label:'Customer sign in',href:'/customer.html',variant:portal==='customer'?'primary':'secondary',block:true});
  return portal==='customer'?customer+staff:staff+customer;
}
function invalid(reason='invalid'){
  title.textContent='Link not valid';
  root.innerHTML='<p class="auth__note">This password reset link is invalid or has expired'+(reason==='expired'?', or it was already used':'')+'.</p>'+button({label:'Request a new reset link',href:'/recovery.html',block:true});
  say('error','For security, each reset link works once and expires after a short time.');
}
function form(markup,submit){
  root.innerHTML='<form class="auth-form" novalidate>'+markup+'</form>';
  const el=root.querySelector('form');
  el.addEventListener('submit',async event=>{
    event.preventDefault();
    const submitButton=el.querySelector('button[type="submit"]');
    if(submitButton.disabled)return;
    const label=submitButton.innerHTML;
    submitButton.disabled=true;submitButton.textContent='Please wait…';
    say('status','');
    try{await submit(el);}catch{say('error','The service could not be reached. Check your connection and try again.');}
    finally{if(submitButton.isConnected){submitButton.disabled=false;submitButton.innerHTML=label;}}
  });
  return el;
}
function passwordError(error){
  if(error?.code==='same_password')return 'Choose a password that is different from your current password.';
  if(error?.code==='weak_password')return 'That password is too weak. Use at least 8 characters with a mix of letters, numbers and symbols.';
  if(error?.status===429)return 'Too many attempts. Wait a minute and try again.';
  if(error?.status===401||error?.status===403||error?.code==='session_not_found')return 'Your reset session expired. Request a new reset link.';
  return 'Password update failed. Check the password requirements or request a new reset link.';
}
function reset(email){
  title.textContent='Choose a new password';
  links.hidden=true;
  form('<p id="account" class="auth__note"></p>'
    +passwordField({id:'password',name:'password',label:'New password',autocomplete:'new-password',hint:'At least 8 characters.',required:false,attrs:{required:true,minlength:8,'data-validate':'new-password'}})
    +passwordField({id:'confirm',name:'confirm',label:'Confirm new password',autocomplete:'new-password',required:false,attrs:{required:true,minlength:8,'data-validate':'match:password','data-mismatch':'Enter matching passwords.'}})
    +button({label:'Save new password',type:'submit',block:true}),async el=>{
    // Too short or not matching: the message shows under the field and that field gets focus.
    if(!validateForm(el))return;
    const password=el.elements.password.value;
    // The password goes only to Supabase Auth, never to the EggTrack API.
    const {error}=await auth.updateUser({password});
    el.reset();
    if(error){say('error',passwordError(error));return;}
    await auth.signOut({scope:'local'}).catch(()=>{});
    rememberPortal(null);
    title.textContent='Password updated';
    root.innerHTML=signInLinks();
    say('success','Your new password is saved. Sign in again with it.');
    title.focus();
  });
  root.querySelector('#account').textContent='Reset password for '+email+'.';
  root.querySelector('#password').focus();
}
async function establish(work){
  const {data,error}=await work();
  if(error||!data?.session){invalid('expired');return;}
  const user=data.user||data.session.user;
  if(!user?.email){invalid();return;}
  reset(user.email);
}
function request(){
  title.textContent='Forgot password';
  form('<p class="auth__note">Enter the email address you use to sign in. We will send you a link to choose a new password.</p>'
    +textField({id:'email',name:'email',label:'Account email',type:'email',attrs:{required:true,autocomplete:'email',maxlength:254,'data-validate':'email'}})
    +button({label:'Send reset link',type:'submit',block:true}),async el=>{
    const email=el.elements.email.value.trim();
    if(!validateForm(el))return;
    const {error}=await auth.resetPasswordForEmail(email,{redirectTo:origin+'/recovery.html'});
    if(error?.status===429||error?.code==='over_email_send_rate_limit'){say('error','Too many reset emails were requested. Wait a while before requesting another link.');return;}
    if(error&&(!error.status||error.status>=500)){say('error','Email delivery is unavailable right now. Try again later or contact the farm administrator.');return;}
    el.reset();
    say('success','If this email is eligible, a reset link is on its way. Check your inbox and spam folder. The link works once.');
  });
}

if(!auth){title.textContent='Password recovery';say('error','Account recovery is unavailable. Contact the farm administrator.');}
else if(callback?.error)invalid(callback.error);
else if(callback?.tokens){
  const tokens=callback.tokens;callback=null;
  root.innerHTML='<p class="auth__note" role="status">Checking your reset link…</p>';
  establish(()=>auth.setSession(tokens)).catch(()=>invalid());
}else if(callback?.tokenHash){
  title.textContent='Reset your password';
  // The one-time token is verified only after a click, so mail scanners cannot consume it.
  form('<p class="auth__note">Continue to choose a new password for your EggTrack account.</p>'+button({label:'Continue password reset',type:'submit',block:true}),async()=>{
    const token=callback.tokenHash;callback=null;
    await establish(()=>auth.verifyOtp({token_hash:token,type:'recovery'}));
  });
}else request();

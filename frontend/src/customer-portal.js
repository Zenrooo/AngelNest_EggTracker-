import {escapeHtml as esc,formatDate,formatPeso,showStatus,setBusy} from './ui.js';
import {signInMessage} from './api.js';
export function mountCustomerPortal(root,{auth,api,onExit}){
 let disposed=false,busy=false;
 function shell(content){root.innerHTML='<main class="login-page"><section class="login-card"><div class="login-brand"><span class="brand">EggTrack</span><p>Customer portal</p></div>'+content+'</section></main>';}
 function login(message=''){
  shell('<h1>Customer sign in</h1><form id="customer-login" novalidate><div class="field"><label for="customer-login-email">Email</label><input id="customer-login-email" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="customer-login-password">Password</label><input id="customer-login-password" name="password" type="password" autocomplete="current-password" required></div><p class="form-feedback" role="status"></p><button class="button primary" type="submit">Sign in</button></form><p class="login-footer"><a href="/customer.html">Create a customer account or shop eggs</a></p><button type="button" class="text-button" data-return>Staff sign in</button>');
  const form=root.querySelector('form'),feedback=form.querySelector('.form-feedback');if(message)showStatus(feedback,'error',message);
  root.querySelector('[data-return]').onclick=()=>onExit();
  form.onsubmit=async e=>{e.preventDefault();e.stopPropagation();if(busy)return;const data=Object.fromEntries(new FormData(form));if(!data.email.trim()||!data.password){showStatus(feedback,'error','Enter your email and password.');return;}
   busy=true;const button=form.querySelector('button');setBusy(button,true,'Signing in…');
   try{if(!auth)throw new Error('Sign-in is unavailable. Contact the farm administrator.');const {error}=await auth.signInWithPassword({email:data.email.trim(),password:data.password});form.elements.password.value='';if(error)throw new Error(signInMessage(error));await load();}
   catch(error){if(!disposed&&form.isConnected)showStatus(feedback,'error',error.message);}
   finally{form.elements.password.value='';busy=false;setBusy(button,false);}
  };
 }
 async function load(){
  try{const result=await api('/customer/me');if(disposed)return;const {customer,purchases,limit}=result;
   shell('<h1>My account</h1><p><strong>'+esc(customer.customer_name)+'</strong></p><p>Customer ID: '+esc(customer.customer_id)+'</p><p>Contact: '+esc(customer.contact_no||'Not provided')+'</p><p><a href="/customer.html">Shop eggs and view orders</a></p><h2>Purchase history</h2>'+(purchases.length?'<div class="table-wrap"><table><thead><tr><th>Date</th><th>Sale</th><th>Total</th></tr></thead><tbody>'+purchases.map(p=>'<tr><td>'+esc(formatDate(p.sale_date))+'</td><td>'+esc(p.sale_no)+'</td><td>'+esc(formatPeso(p.total_amount))+'</td></tr>').join('')+'</tbody></table></div><p class="helper">Showing up to '+limit+' recent purchases.</p>':'<p class="helper">No purchases recorded yet.</p>')+
    '<h2>Change password</h2><form id="customer-password"><div class="field"><label for="customer-new-password">New password</label><input id="customer-new-password" name="password" type="password" autocomplete="new-password" required minlength="8"></div><div class="field"><label for="customer-confirm-password">Confirm new password</label><input id="customer-confirm-password" name="confirmation" type="password" autocomplete="new-password" required minlength="8"></div><p class="form-feedback" role="status"></p><button class="button primary" type="submit">Update password</button></form><button class="text-button" type="button" data-customer-logout>Sign out</button>');
   const form=root.querySelector('#customer-password');form.onsubmit=async e=>{e.preventDefault();e.stopPropagation();if(busy)return;const data=Object.fromEntries(new FormData(form)),feedback=form.querySelector('.form-feedback');
    if(data.password.length<8||data.password!==data.confirmation){showStatus(feedback,'error','Use at least 8 characters and matching passwords.');return;}
    busy=true;const button=form.querySelector('button');setBusy(button,true,'Updating…');try{const {error}=await auth.updateUser({password:data.password});if(error)throw Error();showStatus(feedback,'success','Password updated.');}catch{showStatus(feedback,'error','Password update failed. Check the password requirements and try again.');}finally{form.reset();busy=false;setBusy(button,false);}
   };
   root.querySelector('[data-customer-logout]').onclick=async()=>{if(busy)return;busy=true;try{const {error}=await auth.signOut({scope:'local'});if(error)throw error;if(!disposed)login();}catch{if(!disposed)root.querySelector('[data-customer-logout]').textContent='Sign out failed. Try again.';}finally{busy=false;}};
  }catch(error){if(!disposed)login(error.status===403?'This account is not linked to a customer record. Contact the farm administrator.':error.message);}
 }
 shell('<p role="status">Checking your session…</p>');
 void (async()=>{try{const {data,error}=await auth.getSession();if(error)throw error;if(data.session)await load();else if(!disposed)login();}catch{if(!disposed)login('Sign-in is unavailable. Try again.');}})();
 return ()=>{disposed=true;};
}

import {createClient} from '@supabase/supabase-js';
import {createRegistrationIdentityAdapter} from './registration-admin.js';
import {createRegistrationRateStore} from './registration-rate-store.js';
export function registrationOptions(env,db,makeClient=createClient){
  if(env.EGGTRACK_REGISTRATION_ENABLED!=='true')return {enabled:false};
  if(!env.SUPABASE_SECRET_KEY?.trim())throw new Error('Registration requires a server-only Supabase secret key.');
  const url=env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL;
  try{if(new URL(url).protocol!=='https:')throw Error();}catch{throw new Error('Registration requires a Supabase HTTPS URL.');}
  let admin;
  try{admin=makeClient(url,env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth.admin;}
  catch{throw new Error('Registration identity adapter configuration is invalid.');}
  return {enabled:true,identityProvider:createRegistrationIdentityAdapter(admin),rateStore:createRegistrationRateStore(db),requireSharedRateStore:true};
}

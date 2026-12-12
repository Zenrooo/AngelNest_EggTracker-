import { createClient } from '@supabase/supabase-js';
import './invitation-callback.js';
import './registration-callback.js';
import {apiBase} from './api-base.js';
import {callbackOrigin} from './callback-config.js';
const url = import.meta.env?.VITE_SUPABASE_URL;
const key = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY;
if(typeof window!=='undefined' && import.meta.env?.MODE==='staging')callbackOrigin(window.location.origin,import.meta.env?.VITE_APP_ORIGIN,true);
// Supabase owns session serialization; credentials never use localStorage.
const tabStorage = typeof window==='undefined'?undefined:{
  getItem:key=>window.sessionStorage.getItem(key),
  setItem:(key,value)=>window.sessionStorage.setItem(key,value),
  removeItem:key=>window.sessionStorage.removeItem(key),
};
export const supabase = url && key ? createClient(url, key, {auth:{storage:tabStorage,detectSessionInUrl:false,flowType:'implicit'}}) : null;
export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export function errorMessage(status, code, message) {
  if (!status) return "Can't reach the server. Check your connection and try again.";
  if (status === 401) return 'Your session expired. Please sign in again.';
  if (status === 403) return "Your account doesn't have permission to do this.";
  if (status === 404) return "That record couldn't be found. Refresh and try again.";
  if (status === 410) return 'This invitation is expired or revoked. Ask the farm manager for help.';
  if (status === 429) return 'Too many requests. Wait a minute and try again.';
  if (status >= 500) return 'Something went wrong on our side. Try again, and tell the farm administrator if it keeps happening.';
  if (status === 400 || status === 409) return message || 'Check the entered values and try again.';
  return 'The request could not be completed. Try again.';
}
export function createApiClient({getSession, fetcher = fetch, onUnauthorized = () => {},base=apiBase}) {
  return async (path, options = {}) => {
    let session;
    try { session = (await getSession()).data?.session; }
    catch { throw new ApiError(0,'NETWORK_ERROR',errorMessage(0)); }
    if (!session) { onUnauthorized(); throw new ApiError(401,'UNAUTHORIZED',errorMessage(401)); }
    let response;
    try {
      response = await fetcher(base+'/api' + path, {...options, headers:{...options.headers,
        'Content-Type':'application/json', Authorization:`Bearer ${session.access_token}`},
        signal: options.signal || AbortSignal.timeout(15000)});
    } catch { throw new ApiError(0,'NETWORK_ERROR',errorMessage(0)); }
    let body;
    try { body = response.status === 204 ? null : await response.json(); }
    catch { body = null; }
    if (!response.ok) {
      if (response.status === 401) onUnauthorized();
      throw new ApiError(response.status, body?.error?.code || 'REQUEST_FAILED', errorMessage(response.status,body?.error?.code,body?.error?.message));
    }
    if (body === null && response.status !== 204) throw new ApiError(502,'INVALID_RESPONSE',errorMessage(502));
    return body;
  };
}
export const api = createApiClient({getSession:()=>supabase?.auth.getSession() || Promise.resolve({data:{session:null}}),
  onUnauthorized:()=>window.dispatchEvent(new Event('eggtrack:unauthorized'))});
export function signInMessage(error) {
  if (error?.code === 'email_not_confirmed') return 'Confirm your email address before signing in.';
  if (error?.status === 429 || ['over_request_rate_limit','over_email_send_rate_limit'].includes(error?.code)) return 'Too many sign-in attempts. Wait a moment and try again.';
  if (error?.name === 'AuthRetryableFetchError' || !error?.status) return errorMessage(0);
  if (error?.code === 'invalid_credentials' || error?.status === 400) return 'Incorrect email or password.';
  return 'Sign-in is unavailable. Try again, or contact the farm administrator.';
}

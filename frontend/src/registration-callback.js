export function captureRegistrationCallback(href,replace){
  const url=new URL(href),hash=new URLSearchParams(url.hash.slice(1));
  replace(url.pathname);
  if(hash.has('error')||url.searchParams.has('error')||['access_token','refresh_token','type'].some(k=>hash.getAll(k).length>1)||url.searchParams.getAll('code').length>1)return {error:true};
  const access=hash.get('access_token'),refresh=hash.get('refresh_token'),code=url.searchParams.get('code');
  if(code&&(access||refresh))return {error:true};
  if(access||refresh){
    if(!access||!refresh||hash.get('type')!=='signup'||access.length>8192||refresh.length>8192)return {error:true};
    return {tokens:{access_token:access,refresh_token:refresh}};
  }
  return code?(code.length<=2048?{code}:{error:true}):{};
}
export const registrationPath=typeof window!=='undefined'&&['/register','/register/confirm','/register/status'].includes(window.location.pathname);
export const registrationCallback=typeof window!=='undefined'&&window.location.pathname==='/register/confirm'
  ?captureRegistrationCallback(window.location.href,path=>window.history.replaceState(null,'',path)):null;
// The customer confirmation destination is a separate Vite entry, using the same signup token checks.
// Only URLs carrying Supabase auth parameters are treated as callbacks, so in-page links such as
// /customer.html#orders keep their hash. Every callback is still validated by the function above.
const authParameter=/(?:^|[?#&])(?:access_token|refresh_token|token_hash|type|code|error|error_code|error_description)=/;
export const storefrontCallback=typeof window!=='undefined' && window.location.pathname==='/customer.html' && authParameter.test(window.location.hash+window.location.search)
  ?captureRegistrationCallback(window.location.href,path=>window.history.replaceState(null,'',path)):null;

export const invitationPath = typeof window!=='undefined' && window.location.pathname==='/invite/accept';
export function captureInvitationCallback(href,replace) {
  const url=new URL(href),hash=new URLSearchParams(url.hash.slice(1));
  const id=url.searchParams.get('invitation_id');
  // Scrub all provider secrets/errors/codes before calling the SDK.
  replace(url.pathname+(id?'?invitation_id='+encodeURIComponent(id):''));
  const uuid=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const invalid=!uuid.test(id || '') || url.searchParams.getAll('invitation_id').length!==1 ||
    ['access_token','refresh_token','type'].some(key=>hash.getAll(key).length>1) || url.searchParams.getAll('code').length>1 ||
    hash.has('error') || url.searchParams.has('error');
  if(invalid)return {id,error:true};
  const access=hash.get('access_token'),refresh=hash.get('refresh_token'),code=url.searchParams.get('code');
  if(code && (access || refresh))return {id,error:true};
  if(access || refresh){
    if(!access || !refresh || hash.get('type')!=='invite' || access.length>8192 || refresh.length>8192)return {id,error:true};
    return {id,tokens:{access_token:access,refresh_token:refresh}};
  }
  if(code)return code.length<=2048?{id,code}:{id,error:true};
  return {id};
}
export const invitationCallback=invitationPath?captureInvitationCallback(window.location.href,path=>window.history.replaceState(null,'',path)):null;

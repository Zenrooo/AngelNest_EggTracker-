export function callbackOrigin(current,configured,staging=false){
  let actual;try{actual=new URL(current);}catch{throw new Error('The application origin is invalid.');}
  if(actual.origin!==current||actual.username||actual.password)throw new Error('The application origin is invalid.');
  if(staging){
    let expected;try{expected=new URL(configured);}catch{throw new Error('VITE_APP_ORIGIN must be the staging frontend HTTPS origin.');}
    if(expected.origin!==configured||expected.protocol!=='https:'||expected.username||expected.password||expected.hostname==='localhost'||expected.hostname==='[::1]'||/^127\./.test(expected.hostname))
      throw new Error('VITE_APP_ORIGIN must be the staging frontend HTTPS origin.');
    if(actual.origin!==expected.origin)throw new Error('This application is running on an unapproved origin.');
  }else if(actual.protocol!=='https:'&&!(actual.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(actual.hostname)))
    throw new Error('Authentication requires HTTPS or local development.');
  return actual.origin;
}
export function signupCallbackUrl(current,configured,staging=false){return callbackOrigin(current,configured,staging)+'/register/confirm';}
export function invitationCallbackUrl(current,configured,staging=false){return callbackOrigin(current,configured,staging)+'/invite/accept';}

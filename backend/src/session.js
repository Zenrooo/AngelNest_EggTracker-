// Shared session verification for business routes and the narrow setup routes.
export function verifySupabaseSession(auth) {
  return async (req,res,next)=>{
    const match=/^Bearer ([^\s]{20,8192})$/.exec(req.get('authorization') || '');
    if(!match)return res.status(401).json({error:{code:'UNAUTHORIZED',message:'Sign in with your Supabase account.'}});
    let result;
    try {result=await auth.getUser(match[1]);}
    catch{return res.status(503).json({error:{code:'AUTH_UNAVAILABLE',message:'Authentication service is unavailable.'}});}
    if(result.error?.name==='AuthRetryableFetchError' || result.error?.status>=500)
      return res.status(503).json({error:{code:'AUTH_UNAVAILABLE',message:'Authentication service is unavailable.'}});
    if(result.error || !result.data?.user)
      return res.status(401).json({error:{code:'UNAUTHORIZED',message:'Your session is invalid or expired. Sign in again.'}});
    req.authUser=result.data.user;
    req.accessToken=match[1];
    next();
  };
}

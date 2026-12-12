export function routingConfig(env){
  const staging=env.EGGTRACK_ENVIRONMENT==='staging';
  const raw=env.CORS_ALLOWED_ORIGINS||'';
  const origins=raw?raw.split(',').map(s=>s.trim()):[];
  if(staging&&!origins.length)throw new Error('CORS_ALLOWED_ORIGINS is required for staging.');
  for(const origin of origins){
    let parsed;try{parsed=new URL(origin);}catch{throw new Error('CORS_ALLOWED_ORIGINS must contain HTTPS origins.');}
    if(parsed.protocol!=='https:'||parsed.origin!==origin||parsed.username||parsed.password||parsed.hostname==='localhost'||parsed.hostname==='[::1]'||/^127\./.test(parsed.hostname))
      throw new Error('CORS_ALLOWED_ORIGINS must contain HTTPS origins.');
  }
  const host=env.HOST|| (staging?'0.0.0.0':'127.0.0.1');
  if(!['0.0.0.0','127.0.0.1'].includes(host))throw new Error('HOST must be 127.0.0.1 or 0.0.0.0.');
  return {host,origins};
}
export function corsMiddleware(origins){
  const allowed=new Set(origins);
  return (req,res,next)=>{
    const origin=req.get('Origin');
    res.vary('Origin');
    if(!origin)return next();
    if(!allowed.has(origin))return res.status(403).json({error:{code:'ORIGIN_DENIED',message:'Origin is not allowed.'}});
    res.set('Access-Control-Allow-Origin',origin);
    if(req.method!=='OPTIONS')return next();
    res.vary('Access-Control-Request-Method');res.vary('Access-Control-Request-Headers');
    const methods=['GET','POST','PUT','PATCH','DELETE'];
    const headers=(req.get('Access-Control-Request-Headers')||'').split(',').map(h=>h.trim().toLowerCase()).filter(Boolean);
    if(!methods.includes(req.get('Access-Control-Request-Method'))||headers.some(h=>!['authorization','content-type','idempotency-key'].includes(h)))
      return res.status(403).json({error:{code:'PREFLIGHT_DENIED',message:'Preflight is not allowed.'}});
    res.set('Access-Control-Allow-Methods',methods.join(', '));
    res.set('Access-Control-Allow-Headers','Authorization, Content-Type, Idempotency-Key');
    return res.status(204).end();
  };
}

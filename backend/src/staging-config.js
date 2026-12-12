// Staging is deliberately opt-in and never guesses project identities.
export function inspectStagingConfig(env){
  if(env.EGGTRACK_ENVIRONMENT!=='staging')return;
  const ref=v=>typeof v==='string'&&/^[a-z0-9]{20}$/.test(v);
  if(!ref(env.STAGING_SUPABASE_REF)||!ref(env.PRODUCTION_SUPABASE_REF)||env.STAGING_SUPABASE_REF===env.PRODUCTION_SUPABASE_REF)
    throw new Error('Staging requires distinct explicit staging and production Supabase project references.');
  let supabase,db,origin;
  try{supabase=new URL(env.SUPABASE_URL);db=new URL(env.DATABASE_URL);origin=new URL(env.STAGING_FRONTEND_ORIGIN);}catch{throw new Error('Staging URLs are missing or invalid.');}
  if(supabase.protocol!=='https:'||supabase.hostname!==env.STAGING_SUPABASE_REF+'.supabase.co'||supabase.username||supabase.password||supabase.pathname!=='/'||supabase.search||supabase.hash)
    throw new Error('SUPABASE_URL must match the explicit staging project reference.');
  if(!['postgres:','postgresql:'].includes(db.protocol)||decodeURIComponent(db.username)!=='postgres.'+env.STAGING_SUPABASE_REF||!db.hostname.endsWith('.pooler.supabase.com')||Number(db.port||5432)!==5432)
    throw new Error('DATABASE_URL must use the staging project session pooler.');
  if(origin.protocol!=='https:'||origin.origin!==env.STAGING_FRONTEND_ORIGIN||origin.hostname==='localhost'||/^127\./.test(origin.hostname))
    throw new Error('STAGING_FRONTEND_ORIGIN must be an HTTPS origin.');
  if(!env.SUPABASE_PUBLISHABLE_KEY)throw new Error('The staging public Supabase key is required.');
}
export function validateStagingConfig(env){
  if(env.EGGTRACK_ENVIRONMENT!=='staging')return;
  inspectStagingConfig(env);
  // Runtime remains intentionally disabled until reviewed hosted wiring is provided.
  throw new Error('Staging runtime is not enabled: reviewed hosting, shared limiting, adapter wiring and origin routing are required.');
}

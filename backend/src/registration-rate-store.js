// Shared atomic fixed window. PostgreSQL's clock and row lock coordinate instances.
export function createRegistrationRateStore(db){
  if(typeof db?.write!=='function')throw new Error('A writable shared database is required for registration rate limits.');
  return {async consume(authUserId){
    if(typeof authUserId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(authUserId))throw new Error('Invalid identity.');
    const result=await db.write(client=>client.query(`INSERT INTO public.registration_rate_limit(auth_user_id,window_start,attempts)
      VALUES($1,clock_timestamp(),1)
      ON CONFLICT(auth_user_id) DO UPDATE SET
        window_start=CASE WHEN registration_rate_limit.window_start <= clock_timestamp()-interval '15 minutes'
          THEN clock_timestamp() ELSE registration_rate_limit.window_start END,
        attempts=CASE WHEN registration_rate_limit.window_start <= clock_timestamp()-interval '15 minutes'
          THEN 1 ELSE LEAST(registration_rate_limit.attempts+1,6) END
      RETURNING attempts, GREATEST(1,CEIL(EXTRACT(EPOCH FROM (window_start+interval '15 minutes'-clock_timestamp()))))::int AS retry_after`,[authUserId]));
    return {allowed:result.rows[0].attempts<=5,retryAfter:result.rows[0].retry_after};
  }};
}

import {hasCustomerAccount} from './customer-portal.js';
import {randomUUID} from 'node:crypto';
import {employeePositions} from './employee-routes.js';

export class InvitationError extends Error {
  constructor(status, code, message) { super(message); this.status=status; this.code=code; }
}
const problem = (status,code,message) => new InvitationError(status,code,message);
const uuid = value => typeof value==='string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const openStates = ['sending','sent','reconcile','failed'];
function email(value) {
  if(typeof value!=='string' || value.trim().length>254 || !/^[\x21-\x7e]+$/.test(value.trim()) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
    throw problem(400,'INVALID_INVITATION','Enter a valid email address of up to 254 characters.');
  return value.trim().toLowerCase();
}
function identifier(value, employee=false) {
  if(employee ? !/^EMP-\d{4}$/.test(value) : !uuid(value))
    throw problem(400,'INVALID_INVITATION','Use a valid employee ID, invitation ID and UUID idempotency key.');
}
function publicJob(job, now) {
  const expired=openStates.includes(job.state) && new Date(job.expires_at).getTime()<=now;
  return {invitation_id:job.invitation_id,employee_id:job.employee_id,state:expired?'expired':job.state,expires_at:new Date(job.expires_at).toISOString()};
}

// Constructed only by explicitly enabled HTTP routes with injected dependencies.
// Normal startup has no administrative adapter and defaults to disabled.
export function createEmployeeInvitations({db,auth,admin,clock=()=>Date.now(),ttlMs=3600000}) {
  if(!db?.write || !auth?.getUser || !admin?.send || !admin?.lookup || !Number.isInteger(ttlMs) || ttlMs<60000 || ttlMs>86400000)
    throw new Error('Configure explicit invitation dependencies and an expiration of 1 minute to 24 hours.');
  async function session(token) {
    if(typeof token!=='string' || token.length<20 || token.length>8192 || /\s/.test(token))
      throw problem(401,'UNAUTHORIZED','A valid Supabase session is required.');
    let result;
    try {result=await auth.getUser(token);}catch{throw problem(503,'AUTH_UNAVAILABLE','Authentication is unavailable.');}
    if(result.error?.name==='AuthRetryableFetchError' || result.error?.status>=500)
      throw problem(503,'AUTH_UNAVAILABLE','Authentication is unavailable.');
    if(result.error || !uuid(result.data?.user?.id))throw problem(401,'UNAUTHORIZED','A valid Supabase session is required.');
    return result.data.user;
  }
  async function transaction(token,manager,work) {
    try {
      const user=await session(token);
      return await db.write(async client=>{
        // Same lock as employee administration: role/status changes cannot
        // interleave with reservation, revocation or account-link acceptance.
        await client.query('SELECT pg_advisory_xact_lock(140016)');
        let actor;
        if(manager){
          const {rows}=await client.query(`SELECT e.employee_id,e.position,e.status FROM public.employee_auth_link l
            JOIN public.employee e USING(employee_id) WHERE l.auth_user_id=$1`,[user.id]);
          if(rows.length!==1 || rows[0].position!=='Farm Manager' || rows[0].status!=='Active')
            throw problem(403,'FORBIDDEN','Active Farm Manager access is required.');
          actor=rows[0];
        }
        return work(client,user,actor);
      });
    }catch(error){
      if(error instanceof InvitationError)throw error;
      if(['23505','23503','40001','40P01'].includes(error.code))throw problem(409,'INVITATION_CONFLICT','The invitation could not be completed. Review its status privately.');
      throw problem(503,'INVITATION_UNAVAILABLE','The invitation service could not complete the request.');
    }
  }
  async function eligible(client,employeeId) {
    const {rows}=await client.query('SELECT employee_id,position,status FROM public.employee WHERE employee_id=$1 FOR UPDATE',[employeeId]);
    if(rows.length!==1 || rows[0].status!=='Active' || !employeePositions.includes(rows[0].position))
      throw problem(409,'EMPLOYEE_NOT_ELIGIBLE','An active, recognized employee is required.');
    return rows[0];
  }
  async function deliveryBudget(client,employeeId,normalizedEmail) {
    const {rows}=await client.query(`SELECT COALESCE(sum(attempts),0)::int AS attempts FROM public.employee_invitation
      WHERE created_at >= $3 AND (employee_id=$1 OR normalized_email=$2)`,
    [employeeId,normalizedEmail,new Date(clock()-86400000)]);
    if(rows[0].attempts>=3)throw problem(429,'INVITATION_RATE_LIMITED','The invitation delivery limit has been reached. Review the request later.');
  }
  async function unlinked(client,employeeId,userId=null) {
    const {rows}=await client.query('SELECT auth_user_id,employee_id FROM public.employee_auth_link WHERE employee_id=$1 OR auth_user_id=$2',[employeeId,userId]);
    if(rows.length)throw problem(409,'INVITATION_CONFLICT','The invitation could not be completed. Review its status privately.');
  }
  async function job(client,id) {
    identifier(id);
    const row=(await client.query('SELECT * FROM public.employee_invitation WHERE invitation_id=$1 FOR UPDATE',[id])).rows[0];
    if(!row)throw problem(404,'INVITATION_NOT_FOUND','Invitation request not found.');
    return row;
  }
  function usable(row) {
    if(publicJob(row,clock()).state==='expired')throw problem(410,'INVITATION_CLOSED','This invitation is expired or closed.');
    if(['revoked','expired','accepted'].includes(row.state))throw problem(410,'INVITATION_CLOSED','This invitation is expired or closed.');
  }
  async function dispatch(row) {
    // The sending claim committed before the provider call. Replays cannot send.
    let result;
    try {result=await admin.send(row.normalized_email,{invitationId:row.invitation_id});}catch{result={kind:'unknown'};}
    const providerId=uuid(result?.userId)?result.userId:null;
    const next=result?.kind==='sent'&&providerId?'sent':result?.kind==='not_sent'?'failed':'reconcile';
    // Persist without re-authorizing the manager: the external operation may
    // already have happened. This is private journal cleanup, not a new action.
    async function record(state) {
      return db.write(async client=>{
        await client.query('SELECT pg_advisory_xact_lock(140016)');
        return (await client.query(`UPDATE public.employee_invitation
          SET provider_user_id=COALESCE(provider_user_id,$2),state=CASE WHEN state='sending' THEN $3 ELSE state END,updated_at=now()
          WHERE invitation_id=$1 RETURNING *`,[row.invitation_id,providerId,state])).rows[0];
      });
    }
    try {return publicJob(await record(next),clock());}
    catch{
      try {return publicJob(await record('reconcile'),clock());}
      catch{throw problem(503,'INVITATION_UNAVAILABLE','The invitation outcome requires private reconciliation. Do not resend it.');}
    }
  }
  async function acceptance(client,user,row) {
    const matches=row.provider_user_id===user.id && user.email_confirmed_at && typeof user.email==='string' && email(user.email)===row.normalized_email;
    if(!matches)throw problem(403,'INVITATION_DENIED','This session cannot accept the invitation.');
    if(row.state==='accepted')throw problem(409,'INVITATION_ALREADY_ACCEPTED','This invitation has already been accepted.');
    usable(row);
    if(!['sent','reconcile'].includes(row.state))throw problem(409,'RECONCILIATION_REQUIRED','This invitation requires private review.');
    await eligible(client,row.employee_id);
    await unlinked(client,row.employee_id,user.id);
  }
  return {
    async latest(token,employeeId) {
      return transaction(token,true,async client=>{
        identifier(employeeId,true);
        const employee=(await client.query('SELECT employee_id,position,status FROM public.employee WHERE employee_id=$1',[employeeId])).rows[0];
        if(!employee)throw problem(404,'EMPLOYEE_NOT_FOUND','Employee not found.');
        const linked=(await client.query('SELECT employee_id FROM public.employee_auth_link WHERE employee_id=$1',[employeeId])).rows.length>0;
        const row=(await client.query('SELECT * FROM public.employee_invitation WHERE employee_id=$1 ORDER BY created_at DESC,invitation_id DESC LIMIT 1',[employeeId])).rows[0];
        const invitation=row?publicJob(row,clock()):null;
        const eligible=employee.status==='Active' && employeePositions.includes(employee.position) && !linked;
        let budget=true;
        try {await deliveryBudget(client,employeeId,row?.normalized_email || '');}
        catch(error){if(error.code!=='INVITATION_RATE_LIMITED')throw error;budget=false;}
        const open=invitation && openStates.includes(invitation.state);
        return {invitation,can_request:eligible && budget && !open,
          reason:employee.status!=='Active'?'INACTIVE_EMPLOYEE':linked?'ALREADY_LINKED':!budget?'DELIVERY_LIMIT':open?'OPEN_INVITATION':null,
          actions:{revoke:Boolean(open),retry:Boolean(eligible && budget && invitation?.state==='failed' && row.attempts<3),
            reconcile:Boolean(eligible && ['sending','sent','reconcile'].includes(invitation?.state))}};
      });
    },
    async request(token,employeeId,body,idempotencyKey) {
      const reservation=await transaction(token,true,async(client,_user,actor)=>{
        identifier(employeeId,true);identifier(idempotencyKey);
        if(!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length!==1 || !Object.hasOwn(body,'email'))
          throw problem(400,'INVALID_INVITATION','Supply only the employee email.');
        const normalized=email(body.email);
        const previous=(await client.query('SELECT * FROM public.employee_invitation WHERE idempotency_key=$1',[idempotencyKey])).rows[0];
        if(previous){
          if(previous.employee_id!==employeeId || previous.normalized_email!==normalized || previous.requested_by!==actor.employee_id)
            throw problem(409,'INVITATION_CONFLICT','This idempotency key belongs to another request.');
          return {row:previous,send:false};
        }
        await eligible(client,employeeId);await unlinked(client,employeeId);
        await deliveryBudget(client,employeeId,normalized);
        await client.query("UPDATE public.employee_invitation SET state='expired',updated_at=now() WHERE expires_at <= $1 AND state IN ('sending','sent','reconcile','failed')",[new Date(clock())]);
        const existing=await client.query("SELECT invitation_id FROM public.employee_invitation WHERE (employee_id=$1 OR normalized_email=$2) AND state IN ('sending','sent','reconcile','failed')",[employeeId,normalized]);
        if(existing.rows.length)throw problem(409,'INVITATION_CONFLICT','An invitation request already requires attention.');
        const row=(await client.query(`INSERT INTO public.employee_invitation(invitation_id,employee_id,requested_by,normalized_email,idempotency_key,state,expires_at)
          VALUES($1,$2,$3,$4,$5,'sending',$6) RETURNING *`,[randomUUID(),employeeId,actor.employee_id,normalized,idempotencyKey,new Date(clock()+ttlMs)])).rows[0];
        return {row,send:true};
      });
      return reservation.send?dispatch(reservation.row):publicJob(reservation.row,clock());
    },
    async status(token,id) {
      return transaction(token,true,async client=>publicJob(await job(client,id),clock()));
    },
    async revoke(token,id) {
      return transaction(token,true,async client=>{
        const row=await job(client,id);
        if(row.state==='accepted')throw problem(409,'INVITATION_CONFLICT','An accepted account requires separate access administration.');
        const updated=(await client.query("UPDATE public.employee_invitation SET state='revoked',updated_at=now() WHERE invitation_id=$1 RETURNING *",[id])).rows[0];
        return publicJob(updated,clock());
      });
    },
    async retry(token,id) {
      const claimed=await transaction(token,true,async client=>{
        const row=await job(client,id);usable(row);
        await eligible(client,row.employee_id);await unlinked(client,row.employee_id);
        if(row.state!=='failed' || row.attempts>=3)
          throw problem(409,'RECONCILIATION_REQUIRED','The previous delivery outcome must be reviewed before any resend.');
        await deliveryBudget(client,row.employee_id,row.normalized_email);
        return (await client.query("UPDATE public.employee_invitation SET state='sending',attempts=attempts+1,updated_at=now() WHERE invitation_id=$1 RETURNING *",[id])).rows[0];
      });
      return dispatch(claimed);
    },
    async reconcile(token,id) {
      const row=await transaction(token,true,async client=>{const found=await job(client,id);usable(found);return found;});
      // No email lookup or automatic relinking. A known provider UUID is required.
      let account;
      try {account=row.provider_user_id?await admin.lookup(row.provider_user_id):null;}catch{account=null;}
      return transaction(token,true,async client=>{
        const current=await job(client,id);usable(current);
        await eligible(client,current.employee_id);await unlinked(client,current.employee_id);
        const confirmed=account?.id===current.provider_user_id && account?.confirmed && typeof account.email==='string' && email(account.email)===current.normalized_email;
        const state=current.state==='sent'||confirmed?'sent':'reconcile';
        return publicJob((await client.query('UPDATE public.employee_invitation SET state=$2,updated_at=now() WHERE invitation_id=$1 RETURNING *',[id,state])).rows[0],clock());
      });
    },
    async inspectAcceptance(token,id) {
      return transaction(token,false,async(client,user)=>{
        const row=await job(client,id);
        await acceptance(client,user,row);
        return {employee_id:row.employee_id,state:'ready'};
      });
    },
    async accept(token,id) {
      return transaction(token,false,async(client,user)=>{
        const row=await job(client,id);
        await acceptance(client,user,row);
        if (await hasCustomerAccount(client,user.id)) throw problem(409,'INVITATION_CONFLICT','This account is already linked to a customer.');
        await client.query('INSERT INTO public.employee_auth_link(auth_user_id,employee_id) VALUES($1,$2)',[user.id,row.employee_id]);
        await client.query("UPDATE public.employee_invitation SET state='accepted',updated_at=now() WHERE invitation_id=$1",[id]);
        return {employee_id:row.employee_id,state:'accepted'};
      });
    },
  };
}


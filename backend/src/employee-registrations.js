import {hasCustomerAccount} from './customer-portal.js';
import {randomUUID} from 'node:crypto';
import {employeePositions} from './employee-routes.js';
export class RegistrationError extends Error {
  constructor(status,code,message){super(message);Object.assign(this,{status,code});}
}
const problem=(status,code,message)=>new RegistrationError(status,code,message);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const name=v=>typeof v==='string'&&[...v.trim()].length>=1&&[...v.trim()].length<=20&&!/[\u0000-\u001f\u007f]/.test(v);
function verified(user){
  if(!uuid(user?.id))throw problem(401,'UNAUTHORIZED','A verified Supabase session is required.');
  if(typeof user.email_confirmed_at!=='string'||!Number.isFinite(Date.parse(user.email_confirmed_at)))
    throw problem(403,'EMAIL_VERIFICATION_REQUIRED','Verify your email before requesting employee access.');
  if(typeof user.email!=='string'||user.email.length>254||!/^[\x21-\x7e]+$/.test(user.email)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email))
    throw problem(403,'EMAIL_VERIFICATION_REQUIRED','A confirmed email identity is required.');
  return user.email.trim().toLowerCase();
}
function bodyFields(body,fields){
  if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).length!==fields.length||fields.some(f=>!Object.hasOwn(body,f)))
    throw problem(400,'INVALID_REGISTRATION','Supply only the required registration fields.');
}
function safe(row){
  if(!row)return null;
  return {registration_id:row.registration_id,fname:row.fname,lname:row.lname,email:row.verified_email,state:row.state,
    requested_at:row.requested_at,decided_at:row.decided_at,employee_id:row.employee_id};
}
// Only verified middleware identities enter this service. Provider lookup is read-only and injected.
export function createEmployeeRegistrations({db,identityProvider}){
  async function tx(user,manager,work){
    try{
      if(!uuid(user?.id))throw problem(401,'UNAUTHORIZED','A Supabase session is required.');
      return await db.write(async client=>{
        // Shared with employee changes and invitation acceptance: onboarding paths serialize.
        await client.query('SELECT pg_advisory_xact_lock(140016)');
        let actor;
        if(manager){
          const {rows}=await client.query(`SELECT e.employee_id,e.position,e.status FROM public.employee_auth_link l
            JOIN public.employee e USING(employee_id) WHERE l.auth_user_id=$1`,[user.id]);
          if(rows.length!==1||rows[0].position!=='Farm Manager'||rows[0].status!=='Active')
            throw problem(403,'FORBIDDEN','Active Farm Manager access is required.');
          actor=rows[0];
        }
        return work(client,actor);
      });
    }catch(error){
      if(error instanceof RegistrationError)throw error;
      if(['23505','23503','40001','40P01'].includes(error.code))throw problem(409,'REGISTRATION_CONFLICT','The registration conflicts with an existing record. Refresh its status.');
      throw problem(503,'REGISTRATION_UNAVAILABLE','Employee registration is temporarily unavailable.');
    }
  }
  async function row(client,id){
    if(!uuid(id))throw problem(400,'INVALID_REGISTRATION','Use a valid registration identifier.');
    const found=(await client.query('SELECT * FROM public.employee_registration WHERE registration_id=$1 FOR UPDATE',[id])).rows[0];
    if(!found)throw problem(404,'REGISTRATION_NOT_FOUND','Registration request not found.');
    return found;
  }
  function pending(found,user){
    if(found.auth_user_id===user.id)throw problem(403,'SELF_APPROVAL_DENIED','You cannot decide your own registration.');
    if(found.state!=='pending')throw problem(409,'REGISTRATION_CLOSED','This registration has already been decided.');
  }
  return {
    async submit(user,body){
      const email=verified(user);bodyFields(body,['fname','lname']);
      if(!name(body.fname)||!name(body.lname))throw problem(400,'INVALID_REGISTRATION','Names must contain 1 to 20 characters without control characters.');
      return tx(user,false,async client=>{
        const linked=await client.query('SELECT employee_id FROM public.employee_auth_link WHERE auth_user_id=$1',[user.id]);
        if(linked.rows.length)throw problem(409,'ALREADY_LINKED','This account already has an employee link.');
        // A customer identity can never become a staff identity.
        if(await hasCustomerAccount(client,user.id))throw problem(409,'CUSTOMER_ACCOUNT','This email belongs to a customer account. Register a separate email for staff access.');
        const previous=(await client.query('SELECT * FROM public.employee_registration WHERE auth_user_id=$1',[user.id])).rows[0];
        if(previous){
          if(previous.verified_email!==email||previous.fname!==body.fname.trim()||previous.lname!==body.lname.trim())
            throw problem(409,'REGISTRATION_CONFLICT','A registration already exists. Check its status.');
          return safe(previous);
        }
        return safe((await client.query(`INSERT INTO public.employee_registration(registration_id,auth_user_id,verified_email,fname,lname)
          VALUES($1,$2,$3,$4,$5) RETURNING *`,[randomUUID(),user.id,email,body.fname.trim(),body.lname.trim()])).rows[0]);
      });
    },
    async own(user){
      verified(user);
      return tx(user,false,async client=>({registration:safe((await client.query('SELECT * FROM public.employee_registration WHERE auth_user_id=$1',[user.id])).rows[0]),
        linked:(await client.query('SELECT employee_id FROM public.employee_auth_link WHERE auth_user_id=$1',[user.id])).rows.length>0,
        customer:await hasCustomerAccount(client,user.id)}));
    },
    async list(user,state){
      if(!['pending','approved','rejected'].includes(state))throw problem(400,'INVALID_REGISTRATION','Use pending, approved or rejected.');
      return tx(user,true,async client=>(await client.query('SELECT * FROM public.employee_registration WHERE state=$1 ORDER BY requested_at,registration_id LIMIT 100',[state])).rows.map(safe));
    },
    async approve(user,id,body){
      bodyFields(body,['employee_id']);
      if(typeof body.employee_id!=='string'||!/^EMP-\d{4}$/.test(body.employee_id))throw problem(400,'INVALID_REGISTRATION','Select a valid existing employee.');
      const initial=await tx(user,true,async client=>{const found=await row(client,id);pending(found,user);return found;});
      // Do not hold a transaction/connection during an external provider operation.
      let identity;
      try{identity=await identityProvider.lookup(initial.auth_user_id);}
      catch{throw problem(503,'IDENTITY_UNAVAILABLE','The account could not be verified. Try again later.');}
      if(!identity||identity.id!==initial.auth_user_id)throw problem(409,'IDENTITY_NOT_ELIGIBLE','The account is not eligible for approval.');
      let email;
      try{email=verified(identity);}catch{throw problem(409,'IDENTITY_NOT_ELIGIBLE','The account is not eligible for approval.');}
      if(email!==initial.verified_email)throw problem(409,'IDENTITY_CHANGED','The verified identity changed. Review the registration privately.');
      return tx(user,true,async(client,actor)=>{
        const found=await row(client,id);pending(found,user);
        if(found.auth_user_id!==identity.id||found.verified_email!==email)
          throw problem(409,'IDENTITY_CHANGED','The verified identity changed. Review the registration privately.');
        const employee=(await client.query('SELECT employee_id,position,status FROM public.employee WHERE employee_id=$1 FOR UPDATE',[body.employee_id])).rows[0];
        // Manager accounts require separate intentional provisioning, never self-signup approval.
        if(!employee||employee.status!=='Active'||!employeePositions.includes(employee.position)||employee.position==='Farm Manager')
          throw problem(409,'EMPLOYEE_NOT_ELIGIBLE','Select an active nonmanager employee with a recognized position.');
        const links=await client.query('SELECT employee_id FROM public.employee_auth_link WHERE auth_user_id=$1 OR employee_id=$2',[found.auth_user_id,employee.employee_id]);
        if(links.rows.length)throw problem(409,'REGISTRATION_CONFLICT','The account or employee is already linked.');
        // Preserve the optional invitation alternative without requiring its migration.
        const installed=(await client.query("SELECT to_regclass('public.employee_invitation') AS installed")).rows[0].installed;
        if(installed){
          const open=await client.query(`SELECT invitation_id FROM public.employee_invitation WHERE expires_at>now()
            AND state IN ('sending','sent','reconcile','failed') AND (employee_id=$1 OR provider_user_id=$2 OR normalized_email=$3)`,[employee.employee_id,found.auth_user_id,found.verified_email]);
          if(open.rows.length)throw problem(409,'ONBOARDING_CONFLICT','An invitation requires review before approval.');
        }
        if (await hasCustomerAccount(client,found.auth_user_id)) throw problem(409,'REGISTRATION_CONFLICT','This account is already linked to a customer.');
        await client.query('INSERT INTO public.employee_auth_link(auth_user_id,employee_id) VALUES($1,$2)',[found.auth_user_id,employee.employee_id]);
        return safe((await client.query(`UPDATE public.employee_registration SET state='approved',employee_id=$2,decided_by=$3,decided_at=now()
          WHERE registration_id=$1 RETURNING *`,[id,employee.employee_id,actor.employee_id])).rows[0]);
      });
    },
    async reject(user,id){
      return tx(user,true,async(client,actor)=>{
        const found=await row(client,id);pending(found,user);
        return safe((await client.query("UPDATE public.employee_registration SET state='rejected',decided_by=$2,decided_at=now() WHERE registration_id=$1 RETURNING *",[id,actor.employee_id])).rows[0]);
      });
    },
  };
}

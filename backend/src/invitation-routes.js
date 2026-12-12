import express from 'express';
import {verifySupabaseSession} from './session.js';
import {createEmployeeInvitations,InvitationError} from './employee-invitations.js';

export function invitationRouter(db,auth,{enabled=false,admin,clock}={}) {
  if(typeof enabled!=='boolean')throw new Error('Invitation enablement must be an explicit boolean.');
  if(enabled && !admin)throw new Error('Invitation routes require an explicitly reviewed server-only admin adapter.');
  // Never construct a service or touch the unapplied journal while disabled.
  const service=enabled?createEmployeeInvitations({db,auth,admin,...(clock?{clock}:{})}):null;
  const router=express.Router();
  const gate=(_req,res,next)=>enabled?next():res.status(404).json({error:{code:'NOT_FOUND',message:'API route not found.'}});
  const session=verifySupabaseSession(auth);
  const json=(req,res,next)=>{
    if(req.method==='POST' && !req.is('application/json'))
      return res.status(415).json({error:{code:'JSON_REQUIRED',message:'Send application/json.'}});
    next();
  };
  const parse=express.json({limit:'8kb'});
  const noQuery=(req,res,next)=>{
    if(Object.keys(req.query).length)return res.status(400).json({error:{code:'INVALID_INVITATION',message:'Query parameters are unsupported for invitation operations.'}});
    next();
  };
  const empty=(req,res,next)=>{
    if(req.body!==undefined && (!req.body || typeof req.body!=='object' || Array.isArray(req.body) || Object.keys(req.body).length))
      return res.status(400).json({error:{code:'INVALID_INVITATION',message:'Send an empty JSON object for this operation.'}});
    next();
  };
  const guarded=[gate,session,noQuery];
  const mutation=[...guarded,json,parse];
  router.get('/employee-invitations/capabilities',session,noQuery,async(req,res)=>{
    const {rows}=await db.query(`SELECT e.position,e.status FROM public.employee_auth_link l
      JOIN public.employee e USING(employee_id) WHERE l.auth_user_id=$1`,[req.authUser.id]);
    if(rows.length!==1 || rows[0].position!=='Farm Manager' || rows[0].status!=='Active')
      return res.status(403).json({error:{code:'FORBIDDEN',message:'Active Farm Manager access is required.'}});
    res.json({enabled});
  });
  router.get('/employees/:employeeId/invitations',...guarded,async(req,res)=>{
    res.json(await service.latest(req.accessToken,req.params.employeeId));
  });
  router.get('/employee-invitations/:id/acceptance',...guarded,async(req,res)=>{
    res.json({invitation:await service.inspectAcceptance(req.accessToken,req.params.id)});
  });
  router.post('/employees/:employeeId/invitations',...mutation,async(req,res)=>{
    const invitation=await service.request(req.accessToken,req.params.employeeId,req.body,req.get('Idempotency-Key'));
    res.location('/api/employee-invitations/'+invitation.invitation_id).status(202).json({invitation});
  });
  router.get('/employee-invitations/:id',...guarded,async(req,res)=>{
    res.json({invitation:await service.status(req.accessToken,req.params.id)});
  });
  router.post('/employee-invitations/:id/accept',...mutation,empty,async(req,res)=>{
    res.json({invitation:await service.accept(req.accessToken,req.params.id)});
  });
  // Manager checks and safe retry/reconciliation rules remain in the service.
  for(const operation of ['revoke','retry','reconcile']){
    router.post('/employee-invitations/:id/'+operation,...mutation,empty,async(req,res)=>{
      const invitation=await service[operation](req.accessToken,req.params.id);
      res.status(operation==='revoke'?200:202).json({invitation});
    });
  }
  router.use((error,_req,res,next)=>{
    if(error instanceof InvitationError){
      if(error.status===429)res.set('Retry-After','86400');
      return res.status(error.status).json({error:{code:error.code,message:error.message}});
    }
    // Known body parser failures use the existing application JSON error mapping.
    if(['entity.parse.failed','entity.too.large','charset.unsupported','encoding.unsupported'].includes(error.type))return next(error);
    res.status(503).json({error:{code:'INVITATION_UNAVAILABLE',message:'The invitation service could not complete the request.'}});
  });
  return router;
}

import express from 'express';
import {verifySupabaseSession} from './session.js';
import {createEmployeeRegistrations,RegistrationError} from './employee-registrations.js';
export function registrationRouter(db,auth,{enabled=false,identityProvider,rateStore,requireSharedRateStore=false,clock=()=>Date.now()}={}){
  if(typeof enabled!=='boolean'||(enabled&&typeof identityProvider?.lookup!=='function'))
    throw new Error('Registration activation requires an explicit server-only identity adapter.');
  if(enabled&&requireSharedRateStore&&typeof rateStore?.consume!=='function')
    throw new Error('Registration activation requires a shared rate-limit store.');
  const router=express.Router(),service=enabled?createEmployeeRegistrations({db,identityProvider}):null;
  const gate=(_req,res,next)=>enabled?next():res.status(404).json({error:{code:'NOT_FOUND',message:'API route not found.'}});
  const noQuery=(req,res,next)=>Object.keys(req.query).length?res.status(400).json({error:{code:'INVALID_REGISTRATION',message:'Query parameters are unsupported.'}}):next();
  router.get('/registration/capabilities',noQuery,(_req,res)=>res.json({enabled}));
  const guarded=[gate,verifySupabaseSession(auth)];
  const json=(req,res,next)=>req.is('application/json')?next():res.status(415).json({error:{code:'JSON_REQUIRED',message:'Send application/json.'}});
  const mutations=[...guarded,noQuery,json,express.json({limit:'4kb'})];
  const attempts=new Map();
  const rate=async(req,res,next)=>{
    if(rateStore){
      try{
        const result=await rateStore.consume(req.authUser.id);
        if(result?.allowed===true)return next();
        if(result?.allowed!==false||!Number.isInteger(result.retryAfter)||result.retryAfter<1)throw new Error('Invalid limiter response');
        res.set('Retry-After',String(result.retryAfter));return res.status(429).json({error:{code:'REGISTRATION_RATE_LIMITED',message:'Wait before requesting access again.'}});
      }catch{return res.status(503).json({error:{code:'REGISTRATION_UNAVAILABLE',message:'Employee registration is temporarily unavailable.'}});}
    }
    const now=clock();for(const [key,value]of attempts)if(value.until<=now)attempts.delete(key);
    const key=req.authUser.id,entry=attempts.get(key)||{count:0,until:now+900000};attempts.set(key,entry);
    if(++entry.count>5){res.set('Retry-After',String(Math.max(1,Math.ceil((entry.until-now)/1000))));return res.status(429).json({error:{code:'REGISTRATION_RATE_LIMITED',message:'Wait before requesting access again.'}});}
    next();
  };
  router.post('/registration-requests',...mutations,rate,async(req,res)=>res.status(200).json({registration:await service.submit(req.authUser,req.body)}));
  router.get('/registration-requests/me',...guarded,noQuery,async(req,res)=>res.json(await service.own(req.authUser)));
  router.get('/employee-registrations',...guarded,async(req,res)=>{
    if(Object.keys(req.query).some(k=>k!=='state'))return res.status(400).json({error:{code:'INVALID_REGISTRATION',message:'Only the state filter is supported.'}});
    res.json({registrations:await service.list(req.authUser,req.query.state??'pending'),limit:100});
  });
  router.post('/employee-registrations/:id/approve',...mutations,async(req,res)=>res.json({registration:await service.approve(req.authUser,req.params.id,req.body)}));
  router.post('/employee-registrations/:id/reject',...mutations,async(req,res)=>{
    if(!req.body||Array.isArray(req.body)||Object.keys(req.body).length)return res.status(400).json({error:{code:'INVALID_REGISTRATION',message:'Send an empty JSON object.'}});
    res.json({registration:await service.reject(req.authUser,req.params.id)});
  });
  router.use((error,_req,res,next)=>{
    if(error instanceof RegistrationError)return res.status(error.status).json({error:{code:error.code,message:error.message}});
    if(['entity.parse.failed','entity.too.large','charset.unsupported','encoding.unsupported'].includes(error.type))return next(error);
    res.status(503).json({error:{code:'REGISTRATION_UNAVAILABLE',message:'Employee registration is temporarily unavailable.'}});
  });
  return router;
}

import express from 'express';
import {MongoClient,ObjectId} from 'mongodb';
class DocumentError extends Error {}

// Field names reflect inspected coursework documents; never infer PostgreSQL records.
export const definitions={
 employees:{id:'Employee_ID',strings:['Employee_ID','Fname','Lname','Position','Contact_No','Status']},
 customers:{id:'Customer_ID',strings:['Customer_ID','Customer_Name','Contact_No']},
 productions:{id:'Production_ID',strings:['Production_ID','Size_ID','Employee_ID'],dates:['Production_Date'],numbers:['Quantity']},
 inventories:{id:'Inventory_ID',strings:['Inventory_ID','Size_ID'],dates:['Inventory_Date'],numbers:['Unit_Price','Starting_Stock','Quantity_Produced','Quantity_Sold','Available_Stock']},
 sales:{id:'Sale_ID',strings:['Sale_ID','Sale_Type','Customer_ID','Employee_ID','Size_ID'],dates:['Sale_Date'],numbers:['Quantity_Sold','Unit_Price','Total_Amount']},
 expenses:{id:'Expense_ID',strings:['Expense_ID','Category_Name','Expense_Desc','Employee_ID'],dates:['Expense_Date'],numbers:['Amount']},
};
export function validateDocument(name,body,partial=false){
 const def=definitions[name];if(!def||!body||Array.isArray(body)||typeof body!=='object')throw new DocumentError('Invalid document.');
 const fields=[...def.strings,...def.dates||[],...def.numbers||[]],keys=Object.keys(body);
 if(!keys.length||keys.some(k=>!fields.includes(k)||partial&&k===def.id)||!partial&&fields.some(k=>!Object.hasOwn(body,k)))throw new DocumentError('Supply only the supported fields.');
 const result={};
 for(const key of keys){const value=body[key];
  if(def.strings.includes(key)){if(typeof value!=='string'||!value.trim()||value.length>200||/[\u0000-\u001f\u007f]/.test(value))throw new DocumentError('Invalid text field.');result[key]=value.trim();}
  else if((def.numbers||[]).includes(key)){if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1000000000||(/^(Quantity|Starting|Available)/.test(key)&&!Number.isInteger(value)))throw new DocumentError('Invalid numeric field.');result[key]=value;}
  else{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new DocumentError('Use dates as YYYY-MM-DD.');const date=new Date(value+'T00:00:00.000Z');if(!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==value)throw new DocumentError('Invalid calendar date.');result[key]=date;}
 }
 return result;
}
export function createNosqlDatabase(env){
 const enabled=env.MONGODB_ENABLED==='true';let client,pending,closed=false;
 async function connect(){
  if(!enabled||closed)throw Error('unavailable');
  if(!env.MONGODB_URI||!env.MONGODB_DB_NAME)throw Error('unavailable');
  if(!pending)pending=(async()=>{const next=new MongoClient(env.MONGODB_URI,{maxPoolSize:3,serverSelectionTimeoutMS:2500,connectTimeoutMS:2500,waitQueueTimeoutMS:3000});try{await next.connect();client=next;return next;}catch(error){await next.close();throw error;}})().catch(e=>{pending=null;throw e;});
  const active=await pending;const db=active.db(env.MONGODB_DB_NAME);await db.command({ping:1});return db;
 }
 return {enabled,connect,async close(){closed=true;try{if(pending)await pending;}catch{}await client?.close();}};
}
export function nosqlRouter(service){
 const router=express.Router();
 router.use((req,res,next)=>req.employee?.position==='Farm Manager'?next():res.status(403).json({error:{code:'FORBIDDEN',message:'Farm Manager access is required.'}}));
 const fail=(res,status,code,message)=>res.status(status).json({error:{code,message}});
 router.get('/status',async(_req,res)=>{if(!service.enabled)return res.json({status:'disconnected',dataset:'ITCC 33 Sample / Coursework Dataset'});try{await service.connect();res.json({status:'connected',dataset:'ITCC 33 Sample / Coursework Dataset'});}catch{res.status(503).json({status:'unavailable',error:{code:'NOSQL_UNAVAILABLE',message:'MongoDB connection is unavailable.'}});}});
 router.get('/collections',async(_req,res)=>{try{const db=await service.connect();const available=new Set((await db.listCollections({}, {nameOnly:true}).toArray()).map(x=>x.name));const collections=await Promise.all(Object.keys(definitions).map(async name=>({name,count:available.has(name)?await db.collection(name).countDocuments({}):null,fields:definitions[name]})));res.json({collections});}catch{fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 router.use('/collections/:collection/documents',async(req,res,next)=>{const name=req.params.collection;if(!Object.hasOwn(definitions,name))return fail(res,404,'COLLECTION_NOT_FOUND','Collection not found.');try{const db=await service.connect();const names=await db.listCollections({name},{nameOnly:true}).toArray();if(!names.length)return fail(res,404,'COLLECTION_NOT_FOUND','Collection not found.');req.nosql=db.collection(name);req.definition=definitions[name];req.collectionName=name;next();}catch{fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 router.get('/collections/:collection/documents',async(req,res)=>{try{const page=Number(req.query.page??1),limit=Number(req.query.limit??10),search=req.query.search??'';if(!Number.isInteger(page)||page<1||page>1000||!Number.isInteger(limit)||limit<1||limit>50||typeof search!=='string'||search.length>100||Object.keys(req.query).some(k=>!['page','limit','search'].includes(k)))return fail(res,400,'INVALID_QUERY','Check page, limit and search.');const filter=search?{[req.definition.id]:{$regex:search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'}}:{};const [documents,total]=await Promise.all([req.nosql.find(filter).sort({_id:1}).skip((page-1)*limit).limit(limit).toArray(),req.nosql.countDocuments(filter)]);res.json({documents,total,page,limit});}catch{fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 const objectId=(req,res,next)=>{if(!/^[0-9a-f]{24}$/i.test(req.params.id))return fail(res,400,'INVALID_ID','Use a valid document ID.');req.objectId=new ObjectId(req.params.id);next();};
 router.get('/collections/:collection/documents/:id',objectId,async(req,res)=>{try{const document=await req.nosql.findOne({_id:req.objectId});if(!document)return fail(res,404,'DOCUMENT_NOT_FOUND','Document not found.');res.json({document});}catch{fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 const json=express.json({limit:'8kb'});
 async function hasUniqueIndex(req){const indexes=await req.nosql.indexes();return indexes.some(i=>i.unique===true&&!i.sparse&&!i.partialFilterExpression&&Object.keys(i.key).length===1&&i.key[req.definition.id]===1);}
 router.post('/collections/:collection/documents',json,async(req,res)=>{try{const doc=validateDocument(req.collectionName,req.body);if(!await hasUniqueIndex(req))return fail(res,409,'UNIQUE_INDEX_REQUIRED','A reviewed unique business ID index is required.');doc._eggtrack_coursework_created=true;const result=await req.nosql.insertOne(doc);res.status(201).json({document:{...doc,_id:result.insertedId}});}catch(e){if(e.code===11000)return fail(res,409,'DUPLICATE_ID','Business ID already exists.');if(e instanceof DocumentError)return fail(res,400,'INVALID_DOCUMENT','Check the document fields.');fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 router.patch('/collections/:collection/documents/:id',objectId,json,async(req,res)=>{try{const patch=validateDocument(req.collectionName,req.body,true);const result=await req.nosql.updateOne({_id:req.objectId,_eggtrack_coursework_created:true},{$set:patch});if(!result.matchedCount)return fail(res,409,'EDIT_NOT_ALLOWED','Only records created through this interface can be edited.');res.json({document:await req.nosql.findOne({_id:req.objectId})});}catch(e){if(e instanceof DocumentError)return fail(res,400,'INVALID_DOCUMENT','Check the document fields.');fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 // Preexisting coursework records are never deleted by this module.
 router.delete('/collections/:collection/documents/:id',objectId,async(req,res)=>{try{const result=await req.nosql.deleteOne({_id:req.objectId,_eggtrack_coursework_created:true});if(!result.deletedCount)return fail(res,409,'DELETE_NOT_ALLOWED','Only records created through this interface can be deleted.');res.status(204).end();}catch{fail(res,503,'NOSQL_UNAVAILABLE','MongoDB connection is unavailable.');}});
 return router;
}

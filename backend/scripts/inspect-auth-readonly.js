// Read-only diagnostics. Never print connection strings, keys, tokens or personal data.
import {loadEnvironment,projectRoot} from '../src/env.js';
import {finalDatabase} from '../src/final-api.js';
const env=loadEnvironment();let db;
try{
 db=finalDatabase(env,projectRoot);
 const names=['employee_auth_link','customer_auth_link','employee_registration','registration_rate_limit'];
 const result=await db.query('SELECT name,to_regclass(\'public.\' || name) IS NOT NULL AS present FROM unnest($1::text[]) AS name',[names]);
 const columns=await db.query('SELECT table_name,column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema=$1 AND table_name=ANY($2::text[]) ORDER BY table_name,ordinal_position',['public',['customer_auth_link','employee_auth_link']]);
 const constraints=await db.query('SELECT c.relname AS table_name,con.contype,pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname=ANY($2::text[]) ORDER BY c.relname,con.contype',['public',['customer_auth_link','employee_auth_link']]);
 console.log(JSON.stringify({tables:result.rows,columns:columns.rows,constraints:constraints.rows,registrationEnabled:env.EGGTRACK_REGISTRATION_ENABLED==='true',invitationEnabled:env.EGGTRACK_INVITATIONS_ENABLED==='true'}));
}catch{console.error('Read-only authentication metadata check failed.');process.exitCode=1;}
finally{await db?.close();}

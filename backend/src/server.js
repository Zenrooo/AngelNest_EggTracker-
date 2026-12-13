import { loadEnvironment, projectRoot } from './env.js';
import { finalDatabase, createFinalApp, supabaseAuth } from './final-api.js';
import {validateStagingConfig} from './staging-config.js';
import {registrationOptions} from './registration-bootstrap.js';
import {routingConfig} from './host-routing.js';
import {createNosqlDatabase} from './nosql.js';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

// Hosting options (both off by default for local development).
function hostingOptions(env){
  let trustProxy=false;
  if(env.TRUST_PROXY?.trim()){
    if(!/^[1-5]$/.test(env.TRUST_PROXY.trim()))throw new Error('TRUST_PROXY must be the number of reverse proxies in front of the API (usually 1).');
    trustProxy=Number(env.TRUST_PROXY.trim());
  }
  let frontendDir=null;
  if(env.SERVE_FRONTEND==='true'){
    frontendDir=join(projectRoot,'frontend','dist');
    if(!existsSync(join(frontendDir,'index.html')))throw new Error('SERVE_FRONTEND=true needs a frontend build. Run: npm.cmd run build --prefix frontend');
  }
  return {trustProxy,frontendDir};
}

const env = loadEnvironment();
const port = Number(env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be an integer from 1 to 65535.');
  process.exit(1);
}
let database, auth, app, routing, nosql;
try { validateStagingConfig(env); routing=routingConfig(env); auth = supabaseAuth(env); database = finalDatabase(env, projectRoot);
  nosql=createNosqlDatabase(env);
  app = createFinalApp(database, auth, {invitations:{enabled:env.EGGTRACK_INVITATIONS_ENABLED === 'true'},
    registrations:registrationOptions(env,database),corsOrigins:routing.origins,nosql,...hostingOptions(env)}); }
catch (error) { console.error(error.message); process.exit(1); }
// Bind locally; serve the frontend through the same-origin development proxy.
const server = app.listen(port, routing.host, () => {
  console.log(`EggTrack API listening on http://${routing.host}:${port}`);
  console.log(`Employee registration: ${env.EGGTRACK_REGISTRATION_ENABLED==='true'?'enabled':'disabled'}${env.SERVE_FRONTEND==='true'?' | Serving frontend/dist':''}`);
});
server.on('error', async () => {
  console.error('The API could not start. Check whether PORT is already in use.');
  await database.close();
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => { await Promise.allSettled([database.close(),nosql.close()]); process.exit(0); });
    setTimeout(() => process.exit(1), 5000).unref();
  });
}

// Local-only launcher. Never display credential values or write them to Git.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolveBackendConfig,DATABASE_ENV_NAMES} from '../api/_lib/server-config.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const localEnv={...process.env,LUDHIANA_LOCAL_DEV:'1',LUDHIANA_LOCAL_PROJECT_ROOT:root};
const {values,sources,missing}=resolveBackendConfig({env:localEnv,cwd:root,allowLocal:true});
for(const name of DATABASE_ENV_NAMES)console.log(name+': '+(sources[name]?'SET ('+sources[name]+')':'MISSING'));
if(missing.length){
  console.error('The local backend needs both variables. Pull the Vercel Development variables into .env.local or add the missing entries privately, then run npm run dev again.');
  process.exit(1);
}
const child=spawn(process.platform==='win32'?'npx.cmd':'npx',['vercel','dev',...process.argv.slice(2)],{
  cwd:root,stdio:'inherit',env:{...localEnv,...values}
});
child.on('error',()=>{console.error('Could not start Vercel dev. Run npm install first.');process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??0;});

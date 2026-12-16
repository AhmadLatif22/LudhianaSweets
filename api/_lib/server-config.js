import {existsSync,readFileSync} from 'node:fs';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';

export const DATABASE_ENV_NAMES=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'];
const moduleRoot=fileURLToPath(new URL('../../',import.meta.url));
const isStoreRoot=root=>existsSync(join(root,'vercel.json'))&&existsSync(join(root,'js','supabase-client.js'));
function localProjectRoot(env,cwd){
  // The launcher passes the actual checkout directory even if a Vercel child
  // runs inside a temporary function bundle. Never derive paths from requests.
  const candidates=[];
  if(env.LUDHIANA_LOCAL_PROJECT_ROOT&&isAbsolute(env.LUDHIANA_LOCAL_PROJECT_ROOT))
    candidates.push(env.LUDHIANA_LOCAL_PROJECT_ROOT);
  candidates.push(cwd,moduleRoot);
  for(const candidate of candidates){
    let root=resolve(candidate);
    for(let i=0;i<8;i++){
      if(isStoreRoot(root))return root;
      const parent=dirname(root);if(parent===root)break;root=parent;
    }
  }
  return null;
}
function isDevelopment(env,root){
  // Deployed functions always use the configured Vercel runtime environment.
  // Do not load dotenv files in production, preview or any custom deployment.
  if(env.VERCEL_ENV&&env.VERCEL_ENV!=='development')return false;
  if(env.VERCEL_TARGET_ENV&&env.VERCEL_TARGET_ENV!=='development')return false;
  if(env.LUDHIANA_LOCAL_DEV==='1'||env.VERCEL_DEV==='1'||env.VERCEL_ENV==='development'||env.NODE_ENV==='development')return true;
  // Some local builders omit the Vercel environment marker. A linked,
  // non-production checkout is a local-only fallback; .vercel is ignored.
  return Boolean(root&&env.NODE_ENV!=='production'&&existsSync(join(root,'.vercel','project.json')));
}
export function resolveBackendConfig({env=process.env,cwd=process.cwd(),allowLocal=false}={}){
  const values={},sources={};
  for(const name of DATABASE_ENV_NAMES){
    const value=typeof env[name]==='string'?env[name].trim():'';
    if(value){values[name]=value;sources[name]='runtime environment';}
  }
  const stillMissing=()=>DATABASE_ENV_NAMES.filter(name=>!values[name]);
  if(stillMissing().length){
    const root=localProjectRoot(env,cwd);
    // Explicit local entry points may opt into local files, but a deployed
    // Vercel target must never be overridden even with this option.
    const deployed=(env.VERCEL_ENV&&env.VERCEL_ENV!=='development')||
      (env.VERCEL_TARGET_ENV&&env.VERCEL_TARGET_ENV!=='development');
    if(root&&!deployed&&(allowLocal||isDevelopment(env,root))){
      for(const file of ['.env.local','.vercel/.env.development.local']){
        if(!stillMissing().length)break;
        try{
          const parsed=parseEnv(readFileSync(join(root,file),'utf8'));
          for(const name of stillMissing()){
            const value=typeof parsed[name]==='string'?parsed[name].trim():'';
            if(value){values[name]=value;sources[name]=file;}
          }
        }catch{/* File absent/unreadable: report the missing variables, never the file contents. */}
      }
    }
  }
  return {values,sources,missing:stillMissing()};
}

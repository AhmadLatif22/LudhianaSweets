const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

function fixture(t,local,cache){
  const root=mkdtempSync(join(tmpdir(),'ls-config-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'js'));
  mkdirSync(join(root,'.vercel'));
  writeFileSync(join(root,'vercel.json'),'{}');
  writeFileSync(join(root,'js','supabase-client.js'),'');
  writeFileSync(join(root,'.vercel','project.json'),'{}');
  if(local!==undefined)writeFileSync(join(root,'.env.local'),local);
  if(cache!==undefined)writeFileSync(join(root,'.vercel','.env.development.local'),cache);
  return root;
}
const resolve=async options=>(await import('../api/_lib/server-config.js')).resolveBackendConfig(options);
const sample='SUPABASE_URL="https://local.example.test"\nSUPABASE_SERVICE_ROLE_KEY="dummy-test-key"\nUNRELATED_SECRET=never-return\n';

test('runtime database variables override local files',async t=>{
  const root=fixture(t,sample);
  const result=await resolve({env:{SUPABASE_URL:'https://runtime.example.test',SUPABASE_SERVICE_ROLE_KEY:'runtime-key'},cwd:root});
  assert.deepEqual(result.values,{SUPABASE_URL:'https://runtime.example.test',SUPABASE_SERVICE_ROLE_KEY:'runtime-key'});
  assert.deepEqual(result.missing,[]);
  assert.equal(result.sources.SUPABASE_URL,'runtime environment');
});

test('local developer can recover missing variables from project dotenv and Vercel cache',async t=>{
  const root=fixture(t,'SUPABASE_URL="https://local.example.test"\n', 'SUPABASE_SERVICE_ROLE_KEY="dummy-test-key"\nUNRELATED_SECRET=never-return\n');
  const result=await resolve({env:{VERCEL_ENV:'development'},cwd:root});
  assert.deepEqual(result.values,{SUPABASE_URL:'https://local.example.test',SUPABASE_SERVICE_ROLE_KEY:'dummy-test-key'});
  assert.deepEqual(result.sources,{SUPABASE_URL:'.env.local',SUPABASE_SERVICE_ROLE_KEY:'.vercel/.env.development.local'});
  assert.deepEqual(result.missing,[]);
});

test('function child with different cwd uses the explicit local checkout',async t=>{
  const root=fixture(t,sample);
  const result=await resolve({env:{LUDHIANA_LOCAL_DEV:'1',LUDHIANA_LOCAL_PROJECT_ROOT:root,NODE_ENV:'production'},cwd:tmpdir()});
  assert.equal(result.values.SUPABASE_SERVICE_ROLE_KEY,'dummy-test-key');
  assert.deepEqual(result.missing,[]);
});

test('linked local checkout works even when Vercel omits development markers',async t=>{
  const root=fixture(t,sample);
  const result=await resolve({env:{},cwd:root});
  assert.equal(result.values.SUPABASE_URL,'https://local.example.test');
});

test('deployed production, preview and custom targets do not load local credentials',async t=>{
  const root=fixture(t,sample);
  for(const env of [{VERCEL_ENV:'production'},{VERCEL_ENV:'preview'},{VERCEL_TARGET_ENV:'staging'}]){
    const result=await resolve({env:{...env,LUDHIANA_LOCAL_DEV:'1',LUDHIANA_LOCAL_PROJECT_ROOT:root},cwd:root,allowLocal:true});
    assert.deepEqual(result.values,{});
    assert.deepEqual(result.missing,['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY']);
  }
  const result=await resolve({env:{NODE_ENV:'production'},cwd:root});
  assert.deepEqual(result.values,{});
});

test('missing credentials remain missing; empty and unrelated variables are ignored',async t=>{
  const root=fixture(t,'SUPABASE_URL=""\nUNRELATED_SECRET=never-return\n');
  const result=await resolve({env:{SUPABASE_SERVICE_ROLE_KEY:'runtime-key'},cwd:root,allowLocal:true});
  assert.deepEqual(result.values,{SUPABASE_SERVICE_ROLE_KEY:'runtime-key'});
  assert.deepEqual(result.missing,['SUPABASE_URL']);
});

const envNames=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'];
// Never expose secret values or arbitrary database messages to the browser.
export function adminBackendFailure(error,area='Store backend'){
  if(error?.code==='DATABASE_CONFIG_MISSING'||/Server database is not configured/.test(error?.message||'')){
    const missing=envNames.filter(name=>error?.missing?.includes(name));
    const names=missing.length?missing.join(' and '):envNames.join(' and ');
    return {code:'DATABASE_CONFIG_MISSING',error:`Missing server configuration: ${names}. Set the variable(s) in Vercel Development or .env.local, then restart Vercel dev.`};
  }
  if(['42P01','42703','42883','PGRST202','PGRST204','PGRST205'].includes(error?.code)){
    return {code:'DATABASE_SCHEMA_INCOMPLETE',error:'Supabase schema setup is incomplete. Run the read-only sql/checkout-diagnostics.sql check and apply the required migration.'};
  }
  if(error?.code==='42501'){
    return {code:'DATABASE_PERMISSION_DENIED',error:'The server cannot access a required Supabase object. Verify the server-only service-role key and database grants.'};
  }
  return {code:'BACKEND_UNAVAILABLE',error:area+' unavailable. Check the Vercel server log and run npm run check:backend.'};
}

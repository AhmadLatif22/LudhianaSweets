import { createClient } from '@supabase/supabase-js';

export function response(res, code, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(code).json(body);
}
export function allowMethod(req, res, method = 'POST') {
  if (req.method === method) return true;
  res.setHeader('Allow', method);
  response(res, 405, {error: 'Method not allowed'});
  return false;
}
export function db() {
  const missing = ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'].filter(name=>!process.env[name]);
  if (missing.length) {
    const error=new Error('Server database is not configured (missing '+missing.join(', ')+')');
    error.code='DATABASE_CONFIG_MISSING';error.missing=missing;
    throw error;
  }
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {auth:{persistSession:false,autoRefreshToken:false}});
}
export async function requireAdmin(req) {
  const jwt = /^Bearer (.+)$/i.exec(req.headers.authorization || '')?.[1];
  if (!jwt) return null;
  const supabase = db();
  const {data:{user},error} = await supabase.auth.getUser(jwt);
  if (error || !user) return null;
  const {data:admin,error:adminError} = await supabase.from('store_admins').select('user_id').eq('user_id',user.id).maybeSingle();
  // Database permission/schema failures are not the same as a non-admin user.
  // Still deny access, but allow the handler to explain the actual setup issue.
  if (adminError) throw adminError;
  if (!admin) return null;
  return {user,supabase};
}

export {validUUID,cleanCustomer,cleanItems} from './validation.js';
export {adminBackendFailure} from './backend-errors.js';


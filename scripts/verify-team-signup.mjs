// Disposable CI only. Run the production handlers with local GoTrue and PostgREST.
// The migration replay has a minimal auth schema, so mirror only confirmed identities.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { registerHooks } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'

const { QA_SECRET, PGHOST, PGPORT, PGDATABASE } = process.env
assert(QA_SECRET && PGHOST === '127.0.0.1' && PGPORT === '5434' && PGDATABASE === 'plivex_migration_replay')
const auth = 'http://127.0.0.1:9999'
const mail = 'http://127.0.0.1:8025'
const api = 'http://127.0.0.1:3000'
const request = globalThis.fetch
async function post(path, body) {
  const response = await request(auth + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  })
  const result = await response.json()
  assert(response.ok, path + ' ' + response.status + ' ' + (result.msg || result.error_description || ''))
  return result
}
async function signup(name) {
  const email = name + '@example.test'
  const password = randomBytes(24).toString('hex')
  const account = await post('/signup', { email, password })
  assert(!account.access_token && !account.email_confirmed_at)
  let message
  for (let attempt = 0; attempt < 30 && !message; attempt++) {
    await delay(250)
    const inbox = await (await request(mail + '/api/v1/messages')).json()
    message = inbox.messages.find(m => m.To.some(t => t.Address === email))
  }
  assert(message, 'Missing confirmation email')
  const { HTML } = await (await request(mail + '/api/v1/message/' + message.ID)).json()
  const token_hash = new URL(HTML.match(/href="([^"]*token=[^"]+)"/)[1].replaceAll('&amp;', '&')).searchParams.get('token')
  await post('/verify', { type: 'signup', token_hash })
  const login = await post('/token?grant_type=password', { email, password })
  assert(login.access_token && login.user.email_confirmed_at && login.user.id === account.id)
  assert.match(account.id, /^[a-f0-9-]{36}$/)
  return { id: account.id, email, token: login.access_token }
}
const owner = await signup('owner')
const staff = await signup('employee')
assert.notEqual(owner.id, staff.id)
console.log('Two confirmed accounts and separate password logins passed')
const workspace = 'WS-' + owner.id.toUpperCase()
function sql(query) {
  return execFileSync('psql', ['-XAtq', '-v', 'ON_ERROR_STOP=1'], { input: query, encoding: 'utf8' }).trim()
}
sql(`
begin;
set local session_replication_role='replica';
insert into auth.users(id,email,email_confirmed_at) values ('${owner.id}','${owner.email}',now()),('${staff.id}','${staff.email}',now());
set local session_replication_role='origin';
set local request.jwt.claim.role='service_role';
insert into public.profiles(id,email,full_name,role,workspace_id) values
 ('${owner.id}','${owner.email}','Owner','admin','${workspace}'),
 ('${staff.id}','${staff.email}','Member','admin','WS-${staff.id.toUpperCase()}');
insert into public.workspace_settings(workspace_id,country_code,locale_code,currency_code,created_by)
 values('${workspace}','IN','en-IN','INR','${owner.id}');
insert into public.subscriptions(user_id,user_email,workspace_id,plan_id,tier,status,started_at,expires_at)
 values('${owner.id}','${owner.email}','${workspace}','pro','pro','active',now()-interval '1 day',now()+interval '1 year');
insert into public.workspace_members(membership_key,workspace_id,user_id,owner_id,email,name,role,status)
 values('qa-owner','${workspace}','${owner.id}','${owner.id}','${owner.email}','Owner','admin','active');
commit;`)

function key(role) {
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const data = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({ role, exp: Math.floor(Date.now()/1000)+600 })
  return data + '.' + createHmac('sha256', QA_SECRET).update(data).digest('base64url')
}
const env = { SUPABASE_URL: api, SUPABASE_ANON_KEY: key('anon'), SUPABASE_SERVICE_ROLE_KEY: key('service_role'),
  MAIL_FROM: 'team@example.test', BREVO_API_KEY: 'local-only' }
let handler, outbound
globalThis.Deno = { env: { get: k => env[k] }, serve: fn => { handler = fn } }
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init)
  if (req.url === 'https://api.brevo.com/v3/smtp/email') {
    outbound = await req.json()
    return Response.json({ messageId: 'test' })
  }
  const { origin, pathname, search } = new URL(req.url)
  assert.equal(origin, api)
  const target = pathname.startsWith('/auth/v1/') ? auth : api
  assert.match(pathname, /^\/(auth|rest)\/v1\//)
  const response = await request(new Request(target + pathname.slice(8) + search, req))
  if (!response.ok) console.error(pathname, response.status, (await response.clone().json()).code)
  return response
}
registerHooks({ resolve(specifier, context, next) {
  return next(specifier === 'https://esm.sh/@supabase/supabase-js@2.45.4' ? '@supabase/supabase-js' : specifier, context)
} })
await import('../supabase/functions/send-team-invite/index.ts')
const invite = handler
await import('../supabase/functions/verify-invite-code/index.ts')
const accept = handler
async function invoke(fn, user, body, expected) {
  const res = await fn(new Request(api, { method: 'POST', headers: { Authorization: 'Bearer ' + user.token },
    body: JSON.stringify(body) }))
  const result = await res.json()
  assert.equal(res.status, expected, result.error)
  return result
}
const invitation = { to: staff.email, name: 'Member', role: 'employee' }
const sent = await invoke(invite, owner, invitation, 200)
assert(sent.emailSent && outbound.to[0].email === staff.email)
const code = new URL(outbound.htmlContent.match(/href="([^"]+)"/)[1]).searchParams.get('invite_token')
assert(code && code === sent.code)
await invoke(accept, owner, { code }, 403)
await invoke(accept, staff, { code }, 409)
const body = { code, allowRebind: true }
const joined = await invoke(accept, staff, body, 200)
assert(joined.workspaceId === workspace && joined.role === 'employee' && joined.status === 'active')
await invoke(accept, staff, body, 409)
await invoke(invite, staff, invitation, 403)
assert.equal(sql(`select count(*) from public.workspace_members m join public.profiles p on p.id=m.user_id
 where m.workspace_id='${workspace}' and m.user_id='${staff.id}' and m.status='active'
 and p.workspace_id=m.workspace_id and p.role=m.role and m.role='employee';`), '1')
console.log('Invite link, email binding, workspace confirmation, activation, single use and employee permissions passed')

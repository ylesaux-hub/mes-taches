// Mes tâches : application (données partagées via Supabase)
{
const CFG=window.MT_CONFIG;
const VERSION='1.13 (10 déc.)';
const P_COL={3:'var(--red)',2:'var(--amber)',1:'var(--slate)'};
const P_LBL={3:'Haute',2:'Moyenne',1:'Basse'};
const DAYS=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
let today,T;
function setToday(){today=new Date();today.setHours(0,0,0,0);T=iso(today)}
setToday();
const add=(n,b=today)=>{const d=new Date(b);d.setDate(d.getDate()+n);return iso(d)};
const parseD=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const nextDow=w=>{let n=(w-today.getDay()+7)%7;return add(n===0?7:n)};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Math.random().toString(36).slice(2,9);
const safeCol=c=>/^#[0-9a-fA-F]{6}$/.test(c||'')?c:'#5E6B7A';
function fmt(s){if(!s)return'';if(s===T)return"Aujourd'hui";if(s===add(1))return'Demain';if(s===add(-1))return'Hier';
 return parseD(s).toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'short'})}

/* ---------- Accès aux données ---------- */
const sb=window.__MOCK_SB||window.supabase.createClient(CFG.url,CFG.key);
const ok=r=>{if(r.error)throw r.error;return r.data};
const api={
 async load(){const r=await Promise.all(['profiles','groups','group_members','tasks'].map(x=>sb.from(x).select('*')));return r.map(ok)},
 insert:async(tb,row)=>ok(await sb.from(tb).insert(row).select().single()),
 update:async(tb,id,patch)=>ok(await sb.from(tb).update(patch).eq('id',id)),
 del:async(tb,id)=>ok(await sb.from(tb).delete().eq('id',id)),
 addMember:async(g,email)=>ok(await sb.rpc('add_member',{g,member_email:email})),
 accounts:async()=>ok(await sb.rpc('list_accounts')),
 addMemberId:async(g,member)=>ok(await sb.rpc('add_member_id',{g,member})),
 removeMember:async(g,u)=>ok(await sb.from('group_members').delete().eq('group_id',g).eq('user_id',u))
};
const fromTask=t=>({id:t.id,groupId:t.group_id,title:t.title,desc:t.description||'',due:t.due,prio:t.priority,assignee:t.assignee,done:t.done,doneAt:t.done_at,remindAt:t.remind_at||null,dueTime:t.due_time?String(t.due_time).slice(0,5):null,subtasks:Array.isArray(t.subtasks)?t.subtasks:[]});
const MAP={groupId:'group_id',desc:'description',prio:'priority',doneAt:'done_at',remindAt:'remind_at',dueTime:'due_time'};
const toDb=p=>Object.fromEntries(Object.entries(p).map(([k,v])=>[MAP[k]||k,v]));

/* ---------- État ---------- */
let ME=null,session=null;
let S={people:[],groups:[],members:[],tasks:[],rappels:false,heures:false};
let U={screen:'loading',auth:{tab:'in',msg:null,err:false,busy:false},view:'day',sel:null,f:{p:null},resched:null,side:false,confirmDel:false,toast:null,modal:null,profile:null,push:'off',adding:false,showDone:false,exp:{},allExp:false,offline:false};
const isOpen=t=>U.exp[t.id]??U.allExp;
const P=id=>S.people.find(p=>p.id===id);
const G=id=>S.groups.find(g=>g.id===id);
const membersOf=g=>S.members.filter(m=>m.group_id===g).map(m=>P(m.user_id)).filter(Boolean);
const av=(id,s)=>{const p=P(id);return p?`<span class="av ${s?'s':''}" style="background:${safeCol(p.c)}" title="${esc(p.name)}">${esc((p.name||'?').slice(0,2))}</span>`:''};
const open=()=>S.tasks.filter(t=>!t.done);
const late=t=>!t.done&&t.due&&t.due<T;
const byDue=(a,b)=>(a.due||'9').localeCompare(b.due||'9')||(a.dueTime||'99').localeCompare(b.dueTime||'99')||b.prio-a.prio;
const nowHM=()=>{const d=new Date();return pad(d.getHours())+':'+pad(d.getMinutes())};
const fmtDue=t=>fmt(t.due)+(t.dueTime?' '+t.dueTime:'');
const passF=t=>!U.f.p||t.prio===U.f.p;
// Tâches terminées : section repliée en bas de liste (les plus récentes d'abord)
const doneSec=f=>['Terminées',S.tasks.filter(t=>t.done&&f(t)).sort((a,b)=>(b.doneAt||'').localeCompare(a.doneAt||'')),0,1];
const PURGE='Les tâches terminées sont supprimées automatiquement au bout d\'un mois.';

async function reload(){
 try{const [p,g,m,t]=await api.load();
  S.people=p.map(x=>({id:x.id,name:x.name||x.email||'?',c:x.color,email:x.email,recap:x.recap_hour}));
  S.rappels=p.some(x=>'recap_hour' in x);
  if(!S.heures)S.heures=t.length?t.some(x=>'due_time' in x):!(await sb.from('tasks').select('due_time').limit(1)).error;
  S.groups=g.map(x=>({id:x.id,name:x.name,c:x.color,img:x.img,owner:x.owner})).sort((a,b)=>a.name.localeCompare(b.name,'fr'));
  S.members=m;S.tasks=t.map(fromTask);U.offline=false;
  if(U.view.startsWith('g:')&&!G(U.view.slice(2)))U.view='day';
  if(U.sel&&!S.tasks.find(x=>x.id===U.sel))U.sel=null;
 }catch(e){U.offline=true;console.error(e)}
}
let rlT;
function softReload(){clearTimeout(rlT);rlT=setTimeout(async()=>{
 const a=document.activeElement;if(a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)&&a.id!=='addi'){softReload();return}
 await reload();render()},400)}
async function run(fn,msg){render();try{await fn()}catch(e){console.error(e);toast((msg||'Enregistrement impossible')+' : '+(e.message||'erreur réseau'),null);await reload()}render()}

/* ---------- Rappels : notifications sur cet appareil ---------- */
const PUSH_OK='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window&&!!CFG.vapid;
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const tzName=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Paris'}catch(_){return 'Europe/Paris'}};
const swReady=()=>Promise.race([navigator.serviceWorker.ready,new Promise((_,no)=>setTimeout(()=>no(new Error('service worker indisponible')),8000))]);
async function savePush(sub){const j=sub.toJSON();const r=ok(await sb.rpc('save_push',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_tz:tzName()}));
 if(r==='too_many')throw new Error('trop d\'appareils enregistrés (10 maximum)');if(r!=='ok')throw new Error('appareil refusé')}
// État au démarrage ; réenregistre l'appareil (au cas où une autre personne s'y était connectée)
async function pushCheck(){
 if(!PUSH_OK||!S.rappels){U.push='unsupported';return}
 if(Notification.permission==='denied'){U.push='denied';return}
 try{const sub=await (await swReady()).pushManager.getSubscription();U.push=sub&&Notification.permission==='granted'?'on':'off';if(U.push==='on')await savePush(sub)}catch(e){console.error(e)}}
async function pushOn(){
 U.push='busy';render();
 try{const perm=await Notification.requestPermission();if(perm!=='granted'){U.push=perm==='denied'?'denied':'off';return}
  const reg=await swReady();let sub=await reg.pushManager.getSubscription();
  if(sub&&sub.options&&sub.options.applicationServerKey&&btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')!==CFG.vapid){await sub.unsubscribe();sub=null}
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:unb64(CFG.vapid)});
  await savePush(sub);U.push='on';
  reg.showNotification('Notifications activées',{body:'Tes rappels arriveront ici, même appli fermée.',icon:'icons/icon-192.png',badge:'icons/badge-96.png',tag:'test',lang:'fr'});
 }catch(e){console.error(e);U.push='off';toast('Activation impossible : '+(e.message||'erreur'),null)}
 finally{render()}}
async function pushOff(silent){
 try{const sub=await (await swReady()).pushManager.getSubscription();if(sub){await sb.rpc('delete_push',{p_endpoint:sub.endpoint});await sub.unsubscribe()}}catch(e){console.error(e)}
 if(!silent){U.push='off';render()}}
const BELL='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>';
const hm=d=>pad(d.getHours())+':'+pad(d.getMinutes());
const fmtRem=x=>{const d=new Date(x);return fmt(iso(d))+' '+hm(d)};
const localDT=x=>{const d=new Date(x);return iso(d)+'T'+hm(d)};
const at=(day,h)=>{const d=parseD(day);d.setHours(h,0,0,0);return d};
// Choix rapides de l'heure du rappel (seulement ceux qui sont dans le futur)
function remChoices(t){const now=new Date(),l=[];const inH=new Date(now.getTime()+3600e3);inH.setSeconds(0,0);l.push(['Dans 1 h',inH]);
 if(now.getHours()<17)l.push(['Ce soir 18 h',at(T,18)]);l.push(['Demain 9 h',at(add(1),9)]);
 if(t.due&&t.dueTime){const [h,mi]=t.dueTime.split(':').map(Number),e=parseD(t.due);e.setHours(h,mi,0,0);
  for(const [lb,m] of [["À l'heure de l'échéance",0],['15 min avant',15],['1 h avant',60]]){const d=new Date(e.getTime()-m*60e3);if(d>now)l.push([lb,d])}}
 else if(t.due){const v=at(add(-1,parseD(t.due)),18),j=at(t.due,9);if(v>now&&t.due!==add(1))l.push(['La veille 18 h',v]);if(j>now&&t.due!==add(1))l.push(['Le jour J 9 h',j])}
 return l}

/* ---------- Images de bandeau ---------- */
const IMGS=[['nature','Nature'],['maison','Maison'],['travail','Travail'],['voyage','Voyage'],['montagne','Montagne'],['transport','Transport'],['travaux','Travaux'],['achats','Achats'],['sport','Santé et sport'],['courses','Courses']];
const PHOTOS=['nature','maison','travail','voyage','montagne','transport','travaux','achats','sport'];
const banner=(k,small)=>PHOTOS.includes(k)?`<div class="ph" style="--n:url(img/${k}${small?'-s':''}.webp);--d:url(img/${k}-jour${small?'-s':''}.webp)"></div>`:scene(k);
let svgN=0;
function scene(k){
 const n=++svgN;let s=11,r=()=>(s=s*16807%2147483647)/2147483647,b='';const D='#17191D',A='#E9A13B';
 let sky=['#262B35','#4A4848','#E29A3E','#F6C46A'];
 const trees=(x0,x1,step,max)=>{let o='';for(let x=x0;x<x1;x+=step+r()*40){if(r()<.35)continue;const h=8+r()*max,w=10+r()*20;o+=`<ellipse cx="${x}" cy="${128-h}" rx="${w}" ry="${h}"/><ellipse cx="${x+w*.6}" cy="${130-h*.7}" rx="${w*.7}" ry="${h*.7}"/>`}return `<g fill="#1A1E1C">${o}</g>`};
 const win=(x,y,w,h,p=.45)=>r()<p?`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${A}" opacity="${.6+r()*.4}"/>`:'';
 if(k==='maison'){b=trees(-20,1240,30,18);for(let x=330;x<900;x+=70+r()*50){const w=60+r()*50,h=34+r()*26,y=128-h;b+=`<path d="M${x-6} ${y} L${x+w/2} ${y-26-r()*10} L${x+w+6} ${y}Z" fill="${D}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${D}"/>`+win(x+10,y+10,14,12,.7)+win(x+w-24,y+10,14,12,.6)+`<rect x="${x+w/2-6}" y="${128-18}" width="12" height="18" fill="#2A2420"/>`}}
 else if(k==='travail'){for(let x=-10;x<1220;x+=44+r()*30){const w=40+r()*50,h=40+r()*(x>380&&x<820?95:60),y=130-h;b+=`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${r()<.5?D:'#1E2229'}"/>`;for(let yy=y+8;yy<124;yy+=12)for(let xx=x+6;xx<x+w-8;xx+=11)b+=win(xx,yy,6,6,.28)}}
 else if(k==='voyage'){sky=['#2A2B3C','#6A4A55','#E8865A','#F6C46A'];b=`<circle cx="600" cy="128" r="40" fill="#F8CF7A"/><rect y="126" width="1200" height="34" fill="#1C2733"/>`;for(let i=0;i<7;i++){const w=80-i*9;b+=`<rect x="${600-w/2}" y="${131+i*4}" width="${w}" height="2" fill="#F6C46A" opacity="${.8-i*.09}"/>`}
  b+=`<path d="M812 122 l26 0 l-4 6 l-20 0z M824 120 l0 -26 l12 22z" fill="${D}"/><path d="M380 44 l18 -3 l6 -6 l3 0 l-3 7 l10 -2 l2 2 l-12 4 l2 6 l-3 0 l-5 -5 l-16 3z" fill="${D}"/><path d="M220 58 Q300 50 378 45" stroke="#fff" stroke-opacity=".35" fill="none"/>`}
 else if(k==='montagne'){sky=['#232A36','#4C5161','#D98E4A','#F3C06C'];const m=(c,y,amp,st)=>{let d=`M-10 160 L-10 ${y}`;for(let x=-10;x<=1220;x+=st)d+=` L${x} ${y-r()*amp}`;return `<path d="${d} L1220 160Z" fill="${c}"/>`};b=m('#3B4050',105,55,70)+m('#272B33',120,40,55)+m('#16191C',132,18,40)}
 else if(k==='transport'){b=trees(-20,1240,40,14)+`<rect y="126" width="1200" height="34" fill="#15181B"/>`;for(let i=0;i<12;i++)b+=`<rect x="${i*110-40}" y="142" width="50" height="3" fill="${A}" opacity=".7"/>`;for(let x=120;x<1200;x+=260)b+=`<rect x="${x}" y="70" width="3" height="58" fill="${D}"/><rect x="${x}" y="70" width="18" height="3" fill="${D}"/><circle cx="${x+18}" cy="75" r="14" fill="${A}" opacity=".25"/><circle cx="${x+18}" cy="74" r="3" fill="#FCE2A8"/>`;
  b+=`<path d="M720 132 L900 126 L900 140Z" fill="#FCE2A8" opacity=".35"/><path d="M500 134 h212 q10 0 10-9 v-6 q0-8-10-10 l-46-6 q-30-24-74-24 q-42 0-70 24 l-26 4 q-12 2-12 12 v6 q0 9 16 9z" fill="#1E3B2A"/><path d="M566 101 q24-14 56-14 q26 0 46 16z" fill="#2B3540"/><circle cx="545" cy="134" r="12" fill="#0E0F10"/><circle cx="545" cy="134" r="5" fill="#8C8F92"/><circle cx="680" cy="134" r="12" fill="#0E0F10"/><circle cx="680" cy="134" r="5" fill="#8C8F92"/><circle cx="716" cy="116" r="3.5" fill="#FCE2A8"/>`}
 else if(k==='travaux'){b=trees(-20,1240,40,14);b+=`<g stroke="${D}" stroke-width="3" fill="none">`;for(let x=430;x<=650;x+=55)b+=`<path d="M${x} 128 V48"/>`;for(let y=48;y<=128;y+=20)b+=`<path d="M430 ${y} H650"/>`;b+=`<path d="M430 128 L485 108 M485 108 L540 88"/></g>`;
  const cr=(x,h,l,rr)=>`<rect x="${x}" y="${128-h}" width="7" height="${h}" fill="${D}"/><rect x="${x-rr}" y="${128-h-6}" width="${l+rr}" height="6" fill="${D}"/><rect x="${x-rr}" y="${128-h}" width="20" height="14" fill="${D}"/><path d="M${x+3} ${128-h-6} L${x+3} ${128-h-26} L${x-rr} ${128-h-6} M${x+3} ${128-h-26} L${x+l} ${128-h-6}" stroke="${D}" stroke-width="2"/><path d="M${x+l*.7} ${128-h} V${128-h+38}" stroke="${D}" stroke-width="1.5"/><rect x="${x+l*.7-5}" y="${128-h+38}" width="10" height="8" fill="${A}"/>`;
  b+=cr(700,96,230,70)+cr(250,64,150,40)}
 else if(k==='achats'){for(let x=300;x<900;x+=122){const h=74+r()*20,y=128-h;b+=`<rect x="${x}" y="${y}" width="116" height="${h}" fill="${D}"/><rect x="${x+12}" y="${y+40}" width="92" height="${h-40}" fill="${A}" opacity=".8"/>`;let aw='';for(let i=0;i<6;i++)aw+=`<path d="M${x+4+i*18} ${y+22} h18 v12 q-9 6 -18 0z" fill="${i%2?'#E9E4DA':'#1F5136'}"/>`;b+=aw+`<rect x="${x+20}" y="${y+6}" width="76" height="10" rx="2" fill="#2A2E34"/>`}
  b+=trees(-20,290,30,22)+trees(910,1240,30,22)}
 else if(k==='courses'){b=trees(-20,1240,40,14);const cols=['#2F6B4A','#D08A2A','#B23F2C','#E9C46A'];for(let x=330;x<870;x+=135){b+=`<rect x="${x}" y="60" width="4" height="68" fill="${D}"/><rect x="${x+116}" y="60" width="4" height="68" fill="${D}"/>`;for(let i=0;i<6;i++)b+=`<path d="M${x-4+i*21} 56 h21 v14 q-10 7 -21 0z" fill="${i%2?'#E9E4DA':'#A0463A'}"/>`;b+=`<rect x="${x}" y="104" width="120" height="24" fill="#2A2420"/>`;for(let i=0;i<9;i++)b+=`<circle cx="${x+10+i*12.5}" cy="${100-r()*3}" r="6" fill="${cols[(i+x)%4]}"/>`}}
 else {b=trees(-20,1240,14,26)+`<rect x="1020" y="58" width="180" height="80" fill="#16191D"/><rect x="1095" y="78" width="80" height="60" fill="${A}" opacity=".85"/>`}
 return `<svg viewBox="0 0 1200 160" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>
 <linearGradient id="sk${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset=".45" stop-color="${sky[1]}"/><stop offset=".78" stop-color="${sky[2]}"/><stop offset="1" stop-color="${sky[3]}"/></linearGradient>
 <linearGradient id="gr${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1E2A22"/><stop offset="1" stop-color="#10161A"/></linearGradient></defs>
 <rect width="1200" height="160" fill="url(#sk${n})"/>
 <g fill="#1F2329" opacity=".7"><ellipse cx="300" cy="38" rx="320" ry="16"/><ellipse cx="820" cy="22" rx="380" ry="20"/><ellipse cx="160" cy="84" rx="180" ry="5" opacity=".5"/></g>
 ${k==='voyage'?'':`<rect y="128" width="1200" height="32" fill="url(#gr${n})"/>`}${b}</svg>`}

const ICON={day:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
 week:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
 all:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
 late:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
 done:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>'};
// Groupe partagé : petite icône « deux silhouettes » ; rien pour un groupe où je suis seul
const shared=g=>{const n=S.members.filter(m=>m.group_id===g&&m.user_id!==ME).length;if(!n)return'';const t='Partagé avec '+n+(n>1?' personnes':' personne');
 return `<span class="sh" title="${t}" aria-label="${t}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.1.7 3.5 2.8 3.5 5.7"/></svg></span>`};
const CHECK='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><path d="M20 6 9 17l-5-5"/></svg>';

/* ---------- Écran de connexion ---------- */
function authView(){
 const a=U.auth,t=a.tab;
 const title={in:'Se connecter',forgot:'Mot de passe oublié',reset:'Nouveau mot de passe',invite:'Bienvenue !'}[t];
 const btn=t==='invite'?'Activer mon compte':title;
 return `<div class="hero">${banner('nature')}<div class="t"><div><h1>Mes tâches</h1><p>Tâches partagées, sur téléphone et ordinateur</p></div></div></div>
 <form class="acard" id="authf">
 <h2 style="margin:0;font:700 20px Archivo,sans-serif;font-stretch:112%">${title}</h2>
 ${t==='invite'?'<p class="ahint">Tu as été invité. Choisis ton prénom et ton mot de passe pour finaliser ton compte.</p>':''}
 ${t==='invite'?`<div class="f"><label for="a-name">Prénom</label><input id="a-name" autocomplete="given-name" value="${esc(a.name||'')}" required></div>`:''}
 ${t==='in'||t==='forgot'?`<div class="f"><label for="a-email">E-mail</label><input id="a-email" type="email" autocomplete="email" value="${esc(a.email||'')}" required></div>`:''}
 ${t!=='forgot'?`<div class="f"><label for="a-pass">${t==='in'?'Mot de passe':'Choisis ton mot de passe'}</label><input id="a-pass" type="password" minlength="10" autocomplete="${t==='in'?'current-password':'new-password'}" required>${t!=='in'?'<p class="hint">10 caractères minimum.</p>':''}</div>`:''}
 <button class="big" ${a.busy?'disabled':''}>${a.busy?'Un instant…':btn}</button>
 ${t==='in'?`<button type="button" class="link" data-act="atab" data-t="forgot">Mot de passe oublié ?</button>`:''}
 ${t==='forgot'?`<button type="button" class="link" data-act="atab" data-t="in">Retour à la connexion</button>`:''}
 ${t==='in'?'<p class="ahint" style="margin-top:14px">Accès sur invitation uniquement. Pour obtenir un compte, demande à la personne qui gère l\'appli de t\'inviter.</p>':''}
 ${a.msg?`<div class="msg ${a.err?'err':''}">${esc(a.msg)}</div>`:''}
 </form>`}
const AUTH_ERR=m=>/different from the old/i.test(m)?"Le nouveau mot de passe doit être différent de l'ancien.":/invalid login/i.test(m)?'E-mail ou mot de passe incorrect.':/not confirmed/i.test(m)?"Ton e-mail n'est pas encore confirmé : clique sur le lien reçu par e-mail.":/already registered/i.test(m)?'Un compte existe déjà avec cet e-mail. Connecte-toi.':/rate limit/i.test(m)?"Trop d'e-mails envoyés pour le moment. Réessaie dans une heure.":/password/i.test(m)?'Mot de passe trop faible : 10 caractères minimum.':m;
async function authSubmit(){
 const a=U.auth,v=id=>document.getElementById(id)?.value.trim()||'',pass=document.getElementById('a-pass')?.value||'';
 const back=location.origin+location.pathname;
 a.email=v('a-email')||a.email;a.name=v('a-name')||a.name;
 a.busy=true;a.msg=null;render();
 let r;
 try{
  if(a.tab==='in')r=await sb.auth.signInWithPassword({email:v('a-email'),password:pass});
  else if(a.tab==='forgot'){r=await sb.auth.resetPasswordForEmail(v('a-email'),{redirectTo:back});if(!r.error)Object.assign(a,{msg:'Si un compte existe, un e-mail de réinitialisation vient de partir.',err:false})}
  else if(a.tab==='reset'||a.tab==='invite'){const inv=a.tab==='invite',nm=v('a-name');r=await sb.auth.updateUser({password:pass});
   if(!r.error){a.tab='in';a.busy=false;toast(inv?'Compte prêt, bienvenue !':'Mot de passe modifié',null);const su=r.data.user;await start(su?{user:su}:session);
    if(inv&&nm){try{await api.update('profiles',ME,{name:nm});await reload();render()}catch(_){}}return}}
  if(r.error)Object.assign(a,{msg:AUTH_ERR(r.error.message),err:true});
 }catch(e){Object.assign(a,{msg:'Connexion au serveur impossible. Vérifie ta connexion Internet.',err:true})}
 a.busy=false;render()}

/* ---------- Application ---------- */
function viewInfo(){
 const v=U.view;const mine=open().filter(t=>t.assignee===ME);
 if(v==='day'){const l=mine.filter(t=>t.due&&t.due<=T);return{title:'Ma journée',sub:today.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'}),
  sections:[['En retard',l.filter(late).sort(byDue),1],["Aujourd'hui",l.filter(t=>t.due===T).sort(byDue)]]}}
 if(v==='week'){const secs=[['En retard',mine.filter(late),1]];
  for(let i=0;i<7;i++){const d=add(i);const lbl=i===0?"Aujourd'hui":i===1?'Demain':parseD(d).toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'short'});secs.push([lbl,mine.filter(t=>t.due===d).sort(byDue)])}
  secs.push(['Sans date',mine.filter(t=>!t.due)]);
  return{title:'Ma semaine',sub:'Du '+fmt(T).toLowerCase()+' au '+parseD(add(6)).toLocaleDateString('fr-FR',{weekday:'long',day:'numeric'}),sections:secs}}
 if(v==='all'){return{title:'Toutes les tâches',sub:open().length+' tâches ouvertes',sections:[...S.groups.map(g=>[g.name,open().filter(t=>t.groupId===g.id).sort(byDue)]),doneSec(()=>1)]}}
 if(v==='late'){return{title:'En retard',sub:'À replanifier ou terminer',sections:[['',open().filter(late).sort(byDue),1]]}}
 if(v==='done'){const d=S.tasks.filter(t=>t.done).sort((a,b)=>(b.doneAt||'').localeCompare(a.doneAt||''));const days=[...new Set(d.map(t=>t.doneAt))];
  return{title:'Historique',sub:d.length+' tâches terminées · supprimées au bout d\'un mois',sections:days.map(x=>[x?'Terminées '+(x===T?"aujourd'hui":x===add(-1)?'hier':'le '+fmt(x)):'Terminées',d.filter(t=>t.doneAt===x)])}}
 if(v.startsWith('p:')){const p=P(v.slice(2))||{id:'',name:'?'};const l=open().filter(t=>t.assignee===p.id);return{title:p.id===ME?'Mes tâches':'Tâches de '+p.name,sub:l.length+' tâches ouvertes',sections:[...S.groups.map(g=>[g.name,l.filter(t=>t.groupId===g.id).sort(byDue)]),doneSec(t=>t.assignee===p.id)]}}
 if(v.startsWith('g:')){const g=G(v.slice(2));const l=open().filter(t=>t.groupId===g.id).sort(byDue);const n=membersOf(g.id).length;return{title:g.name,sub:l.length+' tâches ouvertes · '+n+(n>1?' membres':' membre'),sections:[['',l],doneSec(t=>t.groupId===g.id)]}}
}

function side(){
 const o=open(),mine=o.filter(t=>t.assignee===ME),me=P(ME)||{name:'Moi'};
 const nav=(v,label,n,cls='')=>`<button class="nav ${U.view===v?'on':''}" data-act="view" data-v="${v}">${ICON[v]||''}${label}<span class="n ${cls}">${n||''}</span></button>`;
 return `<div class="brand"><span class="logo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6"><path d="M20 6 9 17l-5-5"/></svg></span><b>Mes tâches</b></div>
 <button class="me" data-act="profile">${av(ME)}<div><b>${esc(me.name)}</b><small>${esc(me.email||'')}</small></div></button>
 ${nav('day','Ma journée',mine.filter(t=>t.due&&t.due<=T).length)}
 ${nav('week','Ma semaine',mine.filter(t=>t.due&&t.due<=add(6)).length)}
 ${nav('all','Toutes les tâches',o.length)}
 ${nav('late','En retard',o.filter(late).length,'late')}
 ${nav('done','Historique','')}
 ${S.people.length>1?`<div class="sec">Personnes</div>
 ${S.people.slice().sort((a,b)=>(b.id===ME)-(a.id===ME)||a.name.localeCompare(b.name,'fr')).map(p=>`<button class="nav ${U.view==='p:'+p.id?'on':''}" data-act="view" data-v="p:${p.id}">${av(p.id,1)}${esc(p.name)}${p.id===ME?' (moi)':''}<span class="n">${o.filter(t=>t.assignee===p.id).length}</span></button>`).join('')}`:''}
 <div class="sec">Groupes</div>
 ${S.groups.map(g=>`<button class="nav ${U.view==='g:'+g.id?'on':''}" data-act="view" data-v="g:${g.id}"><span class="dot" style="background:${safeCol(g.c)}"></span>${esc(g.name)}${shared(g.id)}<span class="n">${o.filter(t=>t.groupId===g.id).length}</span></button>`).join('')}
 <button class="nav" data-act="newgroup" style="color:var(--muted)">＋ Nouveau groupe</button>
 <div class="sidefoot"><button class="ghost" data-act="theme">Clair / sombre</button><button class="ghost" data-act="logout">Se déconnecter</button></div><div class="note">Version ${VERSION}</div>`}

function row(t,showGroup){
 const g=G(t.groupId),nd=t.subtasks.filter(x=>x.done).length,nt=t.subtasks.length,ex=nt&&isOpen(t);
 const sd=nt?`<button class="sbtn ${ex?'open':''}" data-act="expand" data-id="${t.id}" aria-expanded="${!!ex}"><i><b style="width:${nd/nt*100}%"></b></i>${nd}/${nt} sous-tâches<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m6 9 6 6 6-6"/></svg></button>`:'';
 const dc=late(t)?'late':t.due===T?'today':'';
 return `<div class="row ${t.done?'done':''} ${U.sel===t.id?'sel':''}" style="--pc:${P_COL[t.prio]||P_COL[2]}" data-act="sel" data-id="${t.id}">
 <button class="chk ${t.done?'on':''}" data-act="toggle" data-id="${t.id}" aria-label="Marquer comme fait">${t.done?CHECK:''}</button>
 <div class="rb"><div class="ti">${esc(t.title)}</div><div class="meta">
 ${showGroup&&g?`<span>${esc(g.name)}</span>`:''}
 ${t.due?`<span class="d ${dc}">${late(t)?'En retard · ':''}${fmtDue(t)}</span>`:''}
 ${t.remindAt&&!t.done&&new Date(t.remindAt)>new Date()?`<span class="rem" title="Rappel">${BELL}${fmtRem(t.remindAt)}</span>`:''}
 ${sd}${t.desc?'<span>Note</span>':''}</div></div>
 ${late(t)?`<button class="resched" data-act="resched" data-id="${t.id}">Replanifier</button>`:''}
 ${av(t.assignee,1)}</div>
 ${ex?`<div class="subs">${t.subtasks.map(x=>`<div class="sub"><button class="chk ${x.done?'on':''}" data-act="rsub" data-id="${t.id}" data-s="${esc(x.id)}" aria-label="Cocher">${x.done?CHECK:''}</button><span class="${x.done?'dn':''}" data-act="rsub" data-id="${t.id}" data-s="${esc(x.id)}">${esc(x.t)}</span></div>`).join('')}<form class="rsubf" data-id="${t.id}"><input id="rsi-${t.id}" placeholder="＋ Ajouter une sous-tâche" autocomplete="off"></form></div>`:''}
 ${U.resched===t.id?`<div class="pop"><button data-act="rs" data-id="${t.id}" data-d="${T}">Aujourd'hui</button><button data-act="rs" data-id="${t.id}" data-d="${add(1)}">Demain</button><button data-act="rs" data-id="${t.id}" data-d="${nextDow(1)}">Lundi prochain</button><button data-act="rs" data-id="${t.id}" data-d="${add(7)}">Dans une semaine</button><input type="date" id="rsdate" data-id="${t.id}" aria-label="Choisir une date"></div>`:''}`}

function main(){
 const g=U.view.startsWith('g:')&&G(U.view.slice(2));
 const menu=`<button class="menu" data-act="side" aria-label="Menu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M3 12h18M3 18h18"/></svg></button>`;
 if(!S.groups.length){const me=P(ME);
  return `<div class="hero">${banner('nature')}<div class="t">${menu}<div><h1>Bienvenue${me?' '+esc(me.name):''}</h1><p>Ton espace est prêt</p></div></div></div>
  <div class="body">${U.offline?'<div class="offline">Hors connexion : impossible de charger tes tâches.</div>':''}<div class="welcome"><h2>Crée ton premier groupe</h2><p>Un groupe rassemble des tâches (Maison, Travail, Vacances…) et les personnes avec qui tu les partages.</p><button class="big" data-act="newgroup">＋ Nouveau groupe</button></div>
  <p class="hint" style="margin-top:14px">Quelqu'un t'a invité ? Ses groupes apparaîtront ici dès qu'il t'aura ajouté avec ton e-mail.</p></div>`}
 const v=viewInfo(),showGroup=!g;
 const secs=v.sections.map(([h,l,isLate,fold])=>[h,l.filter(passF),isLate,fold]).filter(([h,l])=>l.length);
 const total=secs.reduce((a,[,l,,fold])=>a+(fold?0:l.length),0),folded=secs.filter(x=>x[3]);
 const sec=([h,l,isLate])=>`${h?`<div class="grp ${isLate?'late':''}">${esc(h)} <span>${l.length}</span></div>`:''}${l.map(t=>row(t,showGroup)).join('')}`;
 const fsec=([h,l])=>`<button class="grp fold ${U.showDone?'open':''}" data-act="showdone" aria-expanded="${U.showDone}"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>${esc(h)} <span>${l.length}</span></button>${U.showDone?l.map(t=>row(t,showGroup)).join('')+`<p class="hint">${PURGE}</p>`:''}`;
 return `<div class="hero">${banner(g?g.img||'nature':'nature')}<div class="t">${menu}<div><h1>${esc(v.title)}</h1><p>${esc(v.sub)}</p></div>${g?`<button class="hedit" data-act="editgroup" aria-label="Modifier le groupe"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg><span class="lbl">Modifier le groupe</span></button>`:''}</div></div>
 ${U.offline?'<div class="offline">Hors connexion : les dernières modifications ne sont peut-être pas enregistrées.</div>':''}
 <div class="body">
 ${U.view!=='done'?`<form class="add ${U.adding?'adding':''}" id="addf"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--green)" stroke-width="2.4"><path d="M12 5v14M5 12h14"/></svg><input id="addi" autocomplete="off" enterkeyhint="done" placeholder="Ajouter une tâche… ex. Appeler Paul vendredi @Claire !haute"><button>Ajouter</button></form>
 <p class="hint">Saisie rapide : <code>demain</code>, <code>vendredi</code>, <code>15/12</code> pour la date,${S.heures?' <code>14h30</code> pour l\'heure,':''} <code>@Prénom</code> pour assigner, <code>!haute</code> ou <code>!basse</code> pour la priorité.${g?'':' La tâche va dans le groupe « '+esc(S.groups[0].name)+' » si tu n\'es pas dans un groupe.'}</p>`:''}
 <div class="chips"><button class="chip ${U.allExp?'on':''}" data-act="allexp">Déplier les sous-tâches</button>${[3,2,1].map(p=>`<button class="chip ${U.f.p===p?'on':''}" data-act="fp" data-p="${p}">Priorité ${P_LBL[p].toLowerCase()}</button>`).join('')}</div>
 ${total?secs.filter(x=>!x[3]).map(sec).join('')
 :`<div class="empty"><b>${U.view==='day'?'Journée libre':folded.length?'Tout est fait':'Rien ici'}</b>${U.f.p?'Aucune tâche ne correspond aux filtres.':U.view==='done'?'Les tâches terminées apparaîtront ici. '+PURGE:folded.length?'Aucune tâche en cours.':'Ajoute une tâche ci-dessus.'}</div>`}
 ${folded.map(fsec).join('')}
 </div>`}

function remField(t){
 const past=t.remindAt&&new Date(t.remindAt)<=new Date();
 return `<div class="f"><label for="d-rem">Rappel</label>
 <div class="remq">${remChoices(t).map(([l,d])=>`<button class="chip" data-act="rem" data-v="${d.toISOString()}">${l}</button>`).join('')}</div>
 <div class="addm"><input type="datetime-local" id="d-rem" value="${t.remindAt?localDT(t.remindAt):''}" aria-label="Date et heure du rappel">${t.remindAt?'<button class="clr" data-act="remclr">Retirer</button>':''}</div>
 <p class="ahint">${past?'Rappel passé. ':''}${t.remindAt?'Notification envoyée à '+(t.assignee?(t.assignee===ME?'toi':esc(P(t.assignee)?.name||'la personne assignée')):'toi (personne n\'est assignée)')+'.':'Une notification à l\'heure choisie, sur le téléphone et l\'ordinateur de la personne assignée.'}
 ${U.push!=='on'&&(!t.assignee||t.assignee===ME)?' <button class="link" data-act="profile">Active les notifications sur cet appareil</button>':''}</p></div>`}

function detail(){
 const t=S.tasks.find(x=>x.id===U.sel);if(!t)return'';
 const mem=membersOf(t.groupId);
 return `<aside class="detail" style="--pc:${P_COL[t.prio]||P_COL[2]}">
 <div class="dh"><button class="chk ${t.done?'on':''}" data-act="toggle" data-id="${t.id}" style="margin-top:2px">${t.done?CHECK:''}</button>
 <textarea id="d-title" rows="2">${esc(t.title)}</textarea><button class="x" data-act="close" aria-label="Fermer">×</button></div>
 <div class="f"><label for="d-group">Groupe</label><select id="d-group">${S.groups.map(g=>`<option value="${g.id}" ${g.id===t.groupId?'selected':''}>${esc(g.name)}</option>`).join('')}</select></div>
 <div class="f"><label for="d-who">Assignée à</label><select id="d-who"><option value="">Personne</option>${mem.map(p=>`<option value="${p.id}" ${p.id===t.assignee?'selected':''}>${esc(p.name)}</option>`).join('')}</select>${mem.length<2?'<p class="hint">Pour assigner à quelqu\'un d\'autre, ajoute-le au groupe (« Modifier le groupe »).</p>':''}</div>
 <div class="f"><label for="d-due">Échéance</label>${S.heures?`<div class="dt"><input type="date" id="d-due" value="${t.due||''}"><input type="time" id="d-time" value="${t.dueTime||''}" aria-label="Heure de l'échéance" ${t.due?'':'disabled'}></div>`:`<input type="date" id="d-due" value="${t.due||''}">`}</div>
 ${S.rappels?remField(t):''}
 <div class="f"><label>Priorité</label><div class="seg">${[3,2,1].map(p=>`<button data-act="prio" data-p="${p}" class="${t.prio===p?'on':''}" style="--pc:${P_COL[p]}">${P_LBL[p]}</button>`).join('')}</div></div>
 <div class="f"><label>Sous-tâches</label>${t.subtasks.map(s=>`<div class="sub"><button class="chk ${s.done?'on':''}" data-act="subt" data-s="${esc(s.id)}">${s.done?CHECK:''}</button><span class="${s.done?'dn':''}">${esc(s.t)}</span><button class="x" data-act="subdel" data-s="${esc(s.id)}" aria-label="Supprimer">×</button></div>`).join('')}
 <form id="subf" style="margin-top:6px"><input id="subi" placeholder="＋ Ajouter une sous-tâche" autocomplete="off"></form></div>
 <div class="f"><label for="d-desc">Description</label><textarea id="d-desc" placeholder="Détails, numéros, liens…">${esc(t.desc)}</textarea></div>
 <div class="f"><label>Pièces jointes</label><div class="soon"><b>Version 2</b> · photos et documents, réduits automatiquement pour tenir dans l'offre gratuite.</div></div>
 <div class="danger">${U.confirmDel?`<span>Supprimer cette tâche ?</span><button class="yes" data-act="del">Oui, supprimer</button><button data-act="nodel" style="color:var(--ink)">Annuler</button>`:`<button data-act="askdel">Supprimer la tâche</button>`}</div>
 </aside>`}

const GCOLS=['#2F6B4A','#1F5136','#D08A2A','#A0463A','#5E6B7A','#3E5F8A'];
function modal(){
 if(U.profile){const m=U.profile;
  return `<div class="modal" data-act="mclose"><div class="mbox" data-act="mbox" role="dialog" aria-label="Mon profil"><div class="min">
  <h2 style="margin:0 0 4px;font:700 20px Archivo,sans-serif;font-stretch:112%">Mon profil</h2>
  <div class="f"><label for="p-name">Prénom affiché</label><input id="p-name" value="${esc(m.name)}" autocomplete="off"></div>
  <div class="f"><label>Couleur de ton avatar</label><div class="cols">${GCOLS.concat(['#B8701A','#9A4A3A']).map(c=>`<button class="cb ${m.c===c?'on':''}" style="background:${c}" data-act="pcol" data-c="${c}" aria-label="Couleur"></button>`).join('')}</div></div>
  <div class="f"><label for="p-pass">Nouveau mot de passe</label><input id="p-pass" type="password" minlength="10" autocomplete="new-password" placeholder="Laisser vide pour ne pas le changer"><p class="ahint">10 caractères minimum.</p></div>
  ${S.rappels?pushField(m):''}
  <div class="f"><label>Sauvegarde</label><button type="button" class="ghost" data-act="backup">Télécharger mes données</button><p class="ahint">Un fichier avec tous tes groupes et tâches, à garder en lieu sûr.</p></div>
  ${m.msg?`<div class="msg ${m.err?'err':''}">${esc(m.msg)}</div>`:''}
  <div class="mact"><button data-act="mcancel">Annuler</button><button class="ok" data-act="psave">Enregistrer</button></div></div></div></div>`}
 const m=U.modal;if(!m)return'';
 const g=m.id&&G(m.id),own=g&&g.owner===ME,mem=g?membersOf(g.id):[];
 return `<div class="modal" data-act="mclose"><div class="mbox" data-act="mbox" role="dialog" aria-label="${m.id?'Modifier le groupe':'Nouveau groupe'}">
 <div class="mprev">${banner(m.img)}<b>${esc(m.name||'Nouveau groupe')}</b></div>
 <div class="min"><div class="f" style="margin-top:0"><label for="m-name">Nom du groupe</label><input id="m-name" value="${esc(m.name)}" placeholder="ex. Jardin, Projet Alpha…" autocomplete="off"></div>
 <div class="f"><label>Image du bandeau</label><div class="imgs">${IMGS.map(([k,l])=>`<button class="th ${m.img===k?'on':''}" data-act="pickimg" data-k="${k}">${banner(k,1)}<span>${l}</span></button>`).join('')}</div></div>
 <div class="f"><label>Couleur</label><div class="cols">${GCOLS.map(c=>`<button class="cb ${m.c===c?'on':''}" style="background:${c}" data-act="pickcol" data-c="${c}" aria-label="Couleur"></button>`).join('')}</div></div>
 ${g?`<div class="f"><label>Membres du groupe</label>${mem.map(p=>`<div class="mem">${av(p.id,1)}<span>${esc(p.name)}${p.id===g.owner?' <small>· créateur</small>':''}${p.id===ME?' <small>(moi)</small>':''}</span>${own&&p.id!==ME?`<button data-act="rmmem" data-u="${p.id}">Retirer</button>`:''}${!own&&p.id===ME?`<button data-act="rmmem" data-u="${p.id}">Quitter</button>`:''}</div>`).join('')}
 ${addMemberField(m,mem)}
 <p class="hint">${m.accounts?"Une personne absente de la liste doit d'abord recevoir une invitation depuis Supabase (Authentication, puis Users).":"La personne doit d'abord avoir un compte : invite-la depuis Supabase (Authentication, puis Users)."}</p>
 ${m.msg?`<div class="msg ${m.err?'err':''}">${esc(m.msg)}</div>`:''}</div>`:''}
 <div class="mact">${own?(m.confirmDel?`<span style="margin-right:auto;font-size:14px">Supprimer le groupe et ses tâches ?</span><button class="del" style="margin-right:0;background:var(--red);color:#fff;border-color:var(--red)" data-act="gdel">Oui, supprimer</button>`:`<button class="del" data-act="gaskdel">Supprimer le groupe</button>`):''}<button data-act="mcancel">${g?'Fermer':'Annuler'}</button><button class="ok" data-act="msave">${m.id?'Enregistrer':'Créer le groupe'}</button></div></div></div></div>`}

function pushField(m){
 const st=U.push;
 const dev=st==='on'?`<div class="pon"><span>${BELL} Activées sur cet appareil</span><button type="button" class="ghost" data-act="pushoff">Désactiver</button></div>`
  :st==='busy'?'<button type="button" class="ghost" disabled>Un instant…</button>'
  :st==='denied'?'<p class="ahint">Les notifications sont bloquées pour ce site. Autorise-les dans les réglages du navigateur (le cadenas à gauche de l\'adresse, ou Paramètres du téléphone > Applis), puis rouvre ce menu.</p>'
  :st==='unsupported'?'<p class="ahint">Ce navigateur ne permet pas les notifications. Utilise Chrome ou Edge (sur iPhone : installe d\'abord l\'appli sur l\'écran d\'accueil).</p>'
  :'<button type="button" class="ghost" data-act="pushon">Activer les notifications</button>';
 return `<div class="f"><label>Notifications sur cet appareil</label>${dev}<p class="ahint">À activer une fois sur chaque appareil : téléphone et ordinateur.</p></div>
 <div class="f"><label for="p-recap">Récap du matin</label><select id="p-recap"><option value="">Pas de récap</option>${[6,7,8,9,10,11,12].map(h=>`<option value="${h}" ${m.recap===h?'selected':''}>Vers ${h} h</option>`).join('')}</select><p class="ahint">Une notification avec tes tâches du jour et en retard. Rien n'est envoyé les jours sans tâche.</p></div>`}

// Ajout d'un membre : menu déroulant des comptes existants, ou champ e-mail si la liste n'est pas disponible
function addMemberField(m,mem){
 if(!m.accounts)return `<div class="addm"><input id="m-email" type="email" placeholder="E-mail de la personne à ajouter" autocomplete="off"><button data-act="addmem">Ajouter</button></div>`;
 const ids=new Set(mem.map(p=>p.id)),free=m.accounts.filter(a=>!ids.has(a.id));
 if(!free.length)return `<p class="hint" style="margin-top:8px">Tous les comptes existants font déjà partie du groupe.</p>`;
 return `<div class="addm"><select id="m-who" aria-label="Personne à ajouter"><option value="">Choisir une personne…</option>${free.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select><button data-act="addmem">Ajouter</button></div>`}
async function loadAccounts(m){try{const l=await api.accounts();if(U.modal===m&&Array.isArray(l)){m.accounts=l;render()}}catch(e){/* liste indisponible : on garde le champ e-mail */}}

function render(){
 svgN=0;
 const app=document.getElementById('app');
 if(U.screen==='loading'){app.className='app';app.innerHTML='<div class="loading">Chargement…</div>';return}
 if(U.screen==='auth'){app.className='auth';app.innerHTML=authView()+(U.toast?`<div class="toast">${esc(U.toast.msg)}</div>`:'');return}
 app.className='app';
 const ae=document.activeElement,fid=ae&&ae.id,pos=ae&&ae.selectionStart;
 // Garde le texte en cours de saisie (champ actif et champs libres) : sinon un nouvel affichage l'efface
 const keep={};app.querySelectorAll('#addi,#subi,#m-email,#p-pass,[id^="rsi-"]').forEach(el=>{if(el.value)keep[el.id]=el.value});
 if(fid&&ae&&/INPUT|TEXTAREA/.test(ae.tagName)&&ae.type!=='date')keep[fid]=ae.value;
 const scr=app.querySelector('.body')?.scrollTop||0;
 app.innerHTML=`<nav class="side ${U.side?'open':''}">${side()}</nav><div class="scrim ${U.side?'on':''}" data-act="side"></div><main class="main">${main()}</main>${detail()}
 ${U.view!=='done'&&S.groups.length?`<button class="fab" data-act="fab" aria-label="${U.adding?'Fermer':'Nouvelle tâche'}"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6">${U.adding?'<path d="M6 6l12 12M18 6 6 18"/>':'<path d="M12 5v14M5 12h14"/>'}</svg></button>`:''}
 <nav class="tabbar">${[['day','Journée'],['week','Semaine'],['all','Tout']].map(([v,l])=>`<button class="tab ${U.view===v?'on':''}" data-act="view" data-v="${v}">${ICON[v]}${l}</button>`).join('')}<button class="tab ${U.view.startsWith('g:')||U.view.startsWith('p:')||U.view==='late'||U.view==='done'?'on':''}" data-act="side"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>Groupes</button></nav>
 ${modal()}${U.toast?`<div class="toast">${esc(U.toast.msg)}${U.toast.undo?'<button data-act="undo">Annuler</button>':''}</div>`:''}`;
 const b=app.querySelector('.body');if(b)b.scrollTop=scr;
 for(const [k,v] of Object.entries(keep)){const el=document.getElementById(k);if(el)el.value=v}
 if(fid){const el=document.getElementById(fid);if(el){el.focus();try{el.setSelectionRange(pos,pos)}catch(e){}}}
}

function quick(txt){
 let who=null,prio=2,due=null,tm=null,words=[];
 txt=txt.replace(/(^|\s)à\s+(?=\d{1,2}(h|:)\d{0,2}(\s|$))/i,'$1');
 const norm=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
 const g=U.view.startsWith('g:')?U.view.slice(2):S.groups[0].id;
 const mem=membersOf(g);
 for(const w of txt.trim().split(/\s+/)){const l=w.toLowerCase();
  if(l.startsWith('@')&&l.length>1){const p=mem.find(p=>norm(p.name).startsWith(norm(l.slice(1))));if(p)who=p.id;else words.push(w)}
  else if(/^!(haute|h|3)$/.test(l))prio=3;else if(/^!(moyenne|m|2)$/.test(l))prio=2;else if(/^!(basse|b|1)$/.test(l))prio=1;
  else if(l==="aujourd'hui"||l==='auj')due=T;else if(l==='demain')due=add(1);else if(l==='après-demain')due=add(2);
  else if(DAYS.includes(l))due=nextDow(DAYS.indexOf(l));
  else if(S.heures&&/^([01]?\d|2[0-3])(h|:)([0-5]\d)?$/.test(l)){const m=l.match(/^(\d+)(?:h|:)(\d*)$/);tm=pad(+m[1])+':'+(m[2]||'00')}
  else if(/^\d{1,2}\/\d{1,2}$/.test(l)){const [d,m]=l.split('/').map(Number);let x=new Date(today.getFullYear(),m-1,d);if(!isNaN(x)){if(x<today)x.setFullYear(x.getFullYear()+1);due=iso(x)}else words.push(w)}
  else words.push(w)}
 if(!due&&(U.view==='day'||tm))due=T;
 const pv=U.view.startsWith('p:')?U.view.slice(2):null;
 return{group_id:g,title:words.join(' ')||txt.trim(),assignee:who||(pv&&mem.some(p=>p.id===pv)?pv:ME),due,...(S.heures?{due_time:due?(tm||nowHM()):null}:{}),priority:prio,subtasks:[]}}

let undoFn=null,tt;
function toast(msg,fn){undoFn=fn;U.toast={msg,undo:!!fn};clearTimeout(tt);tt=setTimeout(()=>{U.toast=null;undoFn=null;render()},5000)}
const cur=()=>S.tasks.find(x=>x.id===U.sel);
function patch(t,p){Object.assign(t,p);return run(()=>api.update('tasks',t.id,toDb(p)))}

document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]');if(!el)return;
 const a=el.dataset.act,id=el.dataset.id,t=id&&S.tasks.find(x=>x.id===id);
 if(a!=='sel')e.stopPropagation();
 if(a==='mbox')return;
 if(a==='atab'){const em=document.getElementById('a-email');if(em)U.auth.email=em.value.trim();Object.assign(U.auth,{tab:el.dataset.t,msg:null});return render()}
 const mn=document.getElementById('m-name');if(U.modal&&mn)U.modal.name=mn.value;
 const pn=document.getElementById('p-name');if(U.profile&&pn)U.profile.name=pn.value;
 if(a==='view'){U.view=el.dataset.v;U.side=false;U.resched=null;U.sel=null}
 else if(a==='side')U.side=!U.side;
 else if(a==='fab'){U.adding=!U.adding;render();if(U.adding)document.getElementById('addi')?.focus();return}
 else if(a==='sel'){if(e.target.closest('button,input'))return;U.sel=id;U.confirmDel=false}
 else if(a==='close')U.sel=null;
 else if(a==='toggle'){const d=!t.done;if(d)toast('Tâche terminée',()=>patch(t,{done:false,doneAt:null}));patch(t,{done:d,doneAt:d?T:null});return}
 else if(a==='showdone')U.showDone=!U.showDone;
 else if(a==='expand')U.exp[id]=!isOpen(t);
 else if(a==='allexp'){U.allExp=!U.allExp;U.exp={}}
 else if(a==='rsub'){const subs=t.subtasks.map(z=>z.id===el.dataset.s?{...z,done:!z.done}:z);if(subs.every(z=>z.done)&&!t.done)toast('Toutes les sous-tâches sont faites',null);patch(t,{subtasks:subs});return}
 else if(a==='resched')U.resched=U.resched===id?null:id;
 else if(a==='rs'){U.resched=null;toast('Replanifiée : '+fmt(el.dataset.d),null);patch(t,{due:el.dataset.d});return}
 else if(a==='fp')U.f.p=U.f.p===+el.dataset.p?null:+el.dataset.p;
 else if(a==='prio'){patch(cur(),{prio:+el.dataset.p});return}
 else if(a==='subt'){const c=cur();patch(c,{subtasks:c.subtasks.map(z=>z.id===el.dataset.s?{...z,done:!z.done}:z)});return}
 else if(a==='subdel'){const c=cur();patch(c,{subtasks:c.subtasks.filter(x=>x.id!==el.dataset.s)});return}
 else if(a==='askdel')U.confirmDel=true;else if(a==='nodel')U.confirmDel=false;
 else if(a==='del'){const c=cur();S.tasks=S.tasks.filter(x=>x!==c);U.sel=null;U.confirmDel=false;
  toast('Tâche supprimée',()=>run(async()=>{await api.insert('tasks',{id:c.id,...toDb({groupId:c.groupId,title:c.title,desc:c.desc,due:c.due,prio:c.prio,assignee:c.assignee,done:c.done,doneAt:c.doneAt,subtasks:c.subtasks,...(S.rappels?{remindAt:c.remindAt}:{}),...(S.heures?{dueTime:c.dueTime}:{})})});await reload()}));run(()=>api.del('tasks',c.id));return}
 else if(a==='undo'){const f=undoFn;U.toast=null;undoFn=null;if(f)f();else render();return}
 else if(a==='newgroup'){U.modal={id:null,name:'',img:'nature',c:GCOLS[S.groups.length%GCOLS.length]};U.side=false}
 else if(a==='editgroup'){const g=G(U.view.slice(2));U.modal={id:g.id,name:g.name,img:g.img||'nature',c:g.c};loadAccounts(U.modal)}
 else if(a==='pickimg')U.modal.img=el.dataset.k;
 else if(a==='pickcol')U.modal.c=el.dataset.c;
 else if(a==='mclose'||a==='mcancel'){U.modal=null;U.profile=null}
 else if(a==='msave'){const m=U.modal,name=m.name.trim()||'Nouveau groupe';U.modal=null;
  if(m.id){Object.assign(G(m.id),{name,img:m.img,c:m.c});run(()=>api.update('groups',m.id,{name,img:m.img,color:m.c}))}
  else run(async()=>{const g=await api.insert('groups',{name,img:m.img,color:m.c});await reload();U.view='g:'+g.id});return}
 else if(a==='gaskdel')U.modal.confirmDel=true;
 else if(a==='gdel'){const gid=U.modal.id;U.modal=null;U.view='day';run(async()=>{await api.del('groups',gid);await reload()});return}
 else if(a==='addmem'&&document.getElementById('m-who')){const m=U.modal,id=document.getElementById('m-who').value;if(!id)return;
  const who=(m.accounts.find(x=>x.id===id)||{}).name||'La personne';
  run(async()=>{const r=await api.addMemberId(m.id,id);
   if(r==='ok'){Object.assign(m,{msg:who+' a été ajouté au groupe.',err:false});await reload()}
   else if(r==='not_found')Object.assign(m,{msg:"Ce compte n'existe plus.",err:true});
   else Object.assign(m,{msg:"Tu n'as pas le droit de modifier ce groupe.",err:true})});return}
 else if(a==='addmem'){const m=U.modal,em=(document.getElementById('m-email')?.value||'').trim();if(!em)return;
  run(async()=>{const r=await api.addMember(m.id,em);
   if(r==='ok'){Object.assign(m,{msg:em+' a été ajouté au groupe.',err:false});await reload()}
   else if(r==='not_found')Object.assign(m,{msg:"Aucun compte avec cet e-mail. Invite d'abord la personne depuis Supabase, puis réessaie une fois son compte activé.",err:true});
   else Object.assign(m,{msg:"Tu n'as pas le droit de modifier ce groupe.",err:true})});return}
 else if(a==='rmmem'){const m=U.modal,u=el.dataset.u;if(u===ME){U.modal=null;U.view='day'}
  run(async()=>{await api.removeMember(m.id,u);await reload()});return}
 else if(a==='profile'){const p=P(ME)||{};U.profile={name:p.name||'',c:p.c||'#1F5136',recap:p.recap??null};U.side=false;U.sel=null}
 else if(a==='pushon'){pushOn();return}
 else if(a==='pushoff'){pushOff();return}
 else if(a==='rem'){U.resched=null;patch(cur(),{remindAt:el.dataset.v});toast('Rappel : '+fmtRem(el.dataset.v),null);return}
 else if(a==='remclr'){patch(cur(),{remindAt:null});return}
 else if(a==='pcol')U.profile.c=el.dataset.c;
 else if(a==='backup'){run(async()=>{const [profiles,groups,group_members,tasks]=await api.load();
  const blob=new Blob([JSON.stringify({app:'Mes tâches',version:VERSION,date:new Date().toISOString(),profiles,groups,group_members,tasks},null,1)],{type:'application/json'});
  const l=document.createElement('a');l.href=URL.createObjectURL(blob);l.download='mes-taches-sauvegarde-'+T+'.json';document.body.appendChild(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(l.href),5000);toast('Sauvegarde téléchargée',null)});return}
 else if(a==='psave'){const m=U.profile,p=P(ME),pw=document.getElementById('p-pass')?.value||'';
  if(pw&&pw.length<10){Object.assign(m,{msg:'Le mot de passe doit faire au moins 10 caractères.',err:true});return render()}
  const rc=document.getElementById('p-recap'),recap=rc?(rc.value?+rc.value:null):undefined;
  if(p){p.name=m.name.trim()||p.name;p.c=m.c;if(recap!==undefined)p.recap=recap}
  run(async()=>{await api.update('profiles',ME,{name:p.name,color:m.c,...(recap!==undefined?{recap_hour:recap}:{})});
   if(pw){const r=await sb.auth.updateUser({password:pw});if(r.error){Object.assign(m,{msg:AUTH_ERR(r.error.message),err:true});return}toast('Mot de passe modifié',null)}
   U.profile=null});return}
 else if(a==='theme'){const r=document.documentElement,dark=r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;r.dataset.theme=dark?'light':'dark';try{localStorage.setItem('mt-theme',r.dataset.theme)}catch(_){}}
 else if(a==='logout'){(U.push==='on'?pushOff(true):Promise.resolve()).finally(()=>sb.auth.signOut());return}
 render()});

document.addEventListener('submit',e=>{e.preventDefault();
 if(e.target.id==='authf')return authSubmit();
 if(e.target.id==='addf'){const i=document.getElementById('addi');if(!i.value.trim())return;const row=quick(i.value);i.value='';U.adding=false;
  run(async()=>{const r=fromTask(await api.insert('tasks',row));S.tasks.push(r);const p=P(r.assignee);
   toast('Ajoutée'+(r.due?' · '+fmtDue(r):'')+(p?' · '+p.name:''),()=>run(async()=>{S.tasks=S.tasks.filter(x=>x.id!==r.id);await api.del('tasks',r.id)}))});return}
 if(e.target.classList.contains('rsubf')){const t=S.tasks.find(x=>x.id===e.target.dataset.id),i=e.target.querySelector('input'),v=i.value.trim();i.value='';if(v)patch(t,{subtasks:[...t.subtasks,{id:uid(),t:v,done:false}]});return}
 if(e.target.id==='subf'){const i=document.getElementById('subi');if(!i.value.trim())return;const c=cur();const v=i.value.trim();i.value='';patch(c,{subtasks:[...c.subtasks,{id:uid(),t:v,done:false}]});return}
});

document.addEventListener('change',e=>{const c=cur(),id=e.target.id;
 if(id==='rsdate'){const t=S.tasks.find(x=>x.id===e.target.dataset.id);if(e.target.value){U.resched=null;patch(t,{due:e.target.value})}return}
 if(!c)return;
 if(id==='d-title'){const v=e.target.value.trim();if(v&&v!==c.title)patch(c,{title:v})}
 else if(id==='d-group'){const g=e.target.value,keep=S.members.some(m=>m.group_id===g&&m.user_id===c.assignee);patch(c,{groupId:g,...(keep?{}:{assignee:null})})}
 else if(id==='d-who')patch(c,{assignee:e.target.value||null});
 else if(id==='d-due'){const v=e.target.value||null;patch(c,{due:v,...(S.heures?{dueTime:v?(c.dueTime||nowHM()):null}:{})})}
 else if(id==='d-time')patch(c,{dueTime:e.target.value||null});
 else if(id==='d-rem'){const v=e.target.value?new Date(e.target.value).toISOString():null;patch(c,{remindAt:v});if(v)toast('Rappel : '+fmtRem(v),null)}
 else if(id==='d-desc'){if(e.target.value!==c.desc)patch(c,{desc:e.target.value})}
});

// Rappel vide : proposer l'heure actuelle comme point de départ
document.addEventListener('focusin',e=>{if(e.target.id==='d-rem'&&!e.target.value)e.target.value=localDT(new Date())});
document.addEventListener('input',e=>{if(e.target.id==='m-name'&&U.modal){U.modal.name=e.target.value;const b=document.querySelector('.mprev b');if(b)b.textContent=e.target.value||'Nouveau groupe'}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(U.adding){U.adding=false;render()}else if(U.modal||U.profile){U.modal=null;U.profile=null;render()}else if(U.sel){U.sel=null;render()}else if(U.side){U.side=false;render()}}
 if(e.key==='Enter'&&e.target.id==='m-name'){e.preventDefault();document.querySelector('[data-act=msave]').click()}
 if(e.key==='Enter'&&e.target.id==='m-email'){e.preventDefault();document.querySelector('[data-act=addmem]').click()}
 if(e.key==='Enter'&&e.target.id==='d-title'){e.preventDefault();e.target.blur()}});

/* ---------- Démarrage ---------- */
let chan=null;
const pwTab=()=>U.auth.tab==='reset'||U.auth.tab==='invite';
{const h=location.hash+location.search;if(/type=invite/.test(h))Object.assign(U.auth,{tab:'invite'});else if(/type=recovery/.test(h))Object.assign(U.auth,{tab:'reset',msg:'Choisis ton nouveau mot de passe.'})}
const openTask=id=>{if(id&&S.tasks.find(x=>x.id===id)){U.sel=id;U.side=false;U.modal=null;U.profile=null;render()}};
async function start(sess){
 session=sess;ME=sess.user.id;U.screen='app';
 const fromNotif=new URLSearchParams(location.search).get('t');
 if(location.hash.includes('access_token')||location.search.includes('code=')||fromNotif)history.replaceState(null,'',location.pathname);
 await reload();render();openTask(fromNotif);pushCheck().then(render);
 if(!chan&&sb.channel){chan=sb.channel('mt-db').on('postgres_changes',{event:'*',schema:'public'},softReload).subscribe()}
}
function stop(){ME=null;session=null;S={people:[],groups:[],members:[],tasks:[]};U.view='day';U.sel=null;U.screen='auth';if(chan){sb.removeChannel(chan);chan=null}render()}
sb.auth.onAuthStateChange((ev,sess)=>{
 setTimeout(()=>{
  if(ev==='PASSWORD_RECOVERY'){U.screen='auth';U.auth={tab:'reset',msg:'Choisis ton nouveau mot de passe.',err:false,busy:false};render()}
  else if(ev==='SIGNED_OUT')stop();
  else if(sess&&ev==='SIGNED_IN'&&(!session||session.user.id!==sess.user.id)&&!pwTab())start(sess);
  else if(sess)session=sess;
 },0)});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&ME){const t0=T;setToday();if(t0!==T)render();softReload()}});
window.addEventListener('online',()=>{if(ME)softReload()});
(async()=>{
 try{const {data}=await sb.auth.getSession();
  if(pwTab()){U.screen='auth';render();return}
  if(data.session)await start(data.session);else{U.screen='auth';render()}
 }catch(e){U.screen='auth';U.auth.msg='Connexion au serveur impossible. Vérifie ta connexion Internet.';U.auth.err=true;render()}
})();
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
// Toucher une notification alors que l'appli est déjà ouverte : afficher la tâche
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&ME){softReload();openTask(e.data.open)}});
}

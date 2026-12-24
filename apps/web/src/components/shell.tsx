'use client';
import { useEffect,useState } from 'react';
import { usePathname,useRouter } from 'next/navigation';
import { request } from '@/lib';
import { words } from '@/translations';

const nav=[['dashboard','/','◫','reports.read'],['patients','/patients','♙','patients.read'],['therapists','/therapists','✚','therapists.manage'],['appointments','/appointments','▦','appointments.manage'],['treatments','/treatments','◷','appointments.manage'],['finance','/finance','TND','finance.read'],['insurance','/insurance','▤','insurance.manage'],['users','/users','♧','users.manage'],['reports','/reports','▥','finance.read']];
nav.splice(8,0,['audit','/audit','A','users.manage']);
export function useLanguage(){const [lang,setLang]=useState('fr');useEffect(()=>{const value=localStorage.getItem('km_lang')||'fr';setLang(value);document.documentElement.lang=value;document.documentElement.dir=value==='ar'?'rtl':'ltr'},[]);const change=(x:string)=>{localStorage.setItem('km_lang',x);document.documentElement.lang=x;document.documentElement.dir=x==='ar'?'rtl':'ltr';setLang(x)};return {lang,t:words[lang]||words.fr,change}}
export default function Shell({children}:{children:React.ReactNode}){
 const path=usePathname(),router=useRouter(),{lang,t,change}=useLanguage(),[user,setUser]=useState<any>(null),[ready,setReady]=useState(false),[menuOpen,setMenuOpen]=useState(false);
 useEffect(()=>{request('/auth/me').then(setUser).catch(()=>router.replace('/login')).finally(()=>setReady(true))},[router]);
 useEffect(()=>{setMenuOpen(false)},[path]);
 const logout=async()=>{try{await request('/auth/logout',{method:'POST'})}catch{}router.push('/login')};
 if(!ready)return <main className="grid min-h-screen place-items-center text-sm text-muted">{t.loading}</main>;
 if(!user)return null;
 const visibleNav=nav.filter(([,href,,permission])=>href==='/'||user.permissions?.includes(permission));
 const brand=<div className="mb-8 flex items-center gap-3 px-2"><div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-[#0b8e82] to-[#06665f] text-xl font-bold text-white shadow-lg shadow-teal/20">K</div><div><div className="font-bold tracking-tight">Kin\u00e9Manager</div><div className="text-[11px] text-muted">{t.clinic}</div></div></div>;
 const menu=<><div className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.14em] text-[#a4afb8]">Cabinet</div><nav className="space-y-1">{visibleNav.map(([key,href,icon])=><a key={href} href={href as string} className={`side-link ${path===href||href!=='/'&&path.startsWith(href as string+'/')?'active':''}`}><span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-lg bg-current/5 text-[15px]">{icon}</span>{t[key]}</a>)}</nav></>;
 return <div dir={lang==='ar'?'rtl':'ltr'} className="min-h-screen bg-[#f5f8f8] md:flex">
  {menuOpen&&<button aria-label="Fermer le menu" className="fixed inset-0 z-40 bg-[#102c32]/35 backdrop-blur-[2px] md:hidden" onClick={()=>setMenuOpen(false)}/>}
  <aside className={`fixed inset-y-0 left-0 z-50 flex w-[276px] shrink-0 flex-col border-r border-[#e6eceb] bg-white px-5 py-6 shadow-2xl transition-transform duration-200 md:sticky md:top-0 md:h-screen md:w-[248px] md:translate-x-0 md:shadow-none ${menuOpen?'translate-x-0':'-translate-x-full'}`}>
   {brand}{menu}<div className="mt-auto rounded-2xl border border-[#e8efed] bg-gradient-to-br from-[#f4faf9] to-white p-3.5"><div className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-full bg-[#dff1ee] text-xs font-bold text-teal">{user.firstName?.[0]}{user.lastName?.[0]}</div><div className="min-w-0"><a href="/profile" className="truncate text-xs font-semibold hover:text-teal">{user.firstName} {user.lastName}</a><div className="mt-1 truncate text-[10px] text-muted">{user.role}</div></div></div><button onClick={logout} className="mt-3 w-full rounded-lg border border-line bg-white px-3 py-2 text-left text-xs font-semibold text-muted hover:text-teal">{t.signOut} <span className="float-right">↗</span></button></div>
  </aside>
  <div className="min-w-0 flex-1"><header className="sticky top-0 z-30 flex h-[68px] items-center justify-between border-b border-[#e7edec] bg-white/95 px-4 backdrop-blur md:px-8"><div className="flex min-w-0 items-center gap-3"><button aria-label="Ouvrir la navigation" onClick={()=>setMenuOpen(true)} className="grid h-9 w-9 place-items-center rounded-lg border border-line text-lg md:hidden">☰</button><div className="min-w-0"><div className="truncate text-sm font-semibold md:text-xs md:font-normal md:text-muted">{t[nav.find(([,href])=>href===path)?.[0]||'dashboard']}</div><div className="hidden text-[10px] text-muted md:block">Espace de travail · Cabinet de kinésithérapie</div></div></div><div className="flex items-center gap-2 sm:gap-3"><select aria-label="Language" className="field w-[104px] py-2 text-xs sm:w-[120px]" value={lang} onChange={e=>change(e.target.value)}><option value="fr">FR · Français</option><option value="en">EN · English</option><option value="ar">AR · العربية</option></select><a href="/profile" aria-label="Mon profil" className="hidden h-9 w-9 place-items-center rounded-full bg-[#e8f5f3] text-xs font-bold text-teal sm:grid">{user.firstName?.[0]}{user.lastName?.[0]}</a></div></header>
   <main className="mx-auto w-full max-w-[1500px] p-4 sm:p-5 md:px-8 md:py-7">{children}</main>
  </div>
 </div>
}

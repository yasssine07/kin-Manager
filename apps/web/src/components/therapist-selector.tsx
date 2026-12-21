'use client';
import { useMemo, useState } from 'react';

export default function TherapistSelector({therapists,value,onChange}:{therapists:any[];value:string;onChange:(id:string)=>void}){
 const [query,setQuery]=useState('');
 const options=useMemo(()=>therapists.filter(t=>`${t.firstName} ${t.lastName} ${t.specialty||''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())||t.id===value),[therapists,query,value]);
 return <div className="space-y-2"><input type="search" aria-label="Rechercher un kinésithérapeute" placeholder="Rechercher un nom ou une spécialité…" className="field" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Kinésithérapeute responsable" value={value} onChange={e=>onChange(e.target.value)} className="field"><option value="">Aucun kinésithérapeute attribué</option>{options.map(t=><option key={t.id} value={t.id}>{t.firstName} {t.lastName}{t.specialty?` · ${t.specialty}`:''}</option>)}</select><p className="text-xs text-muted">{options.length} kinésithérapeute{options.length===1?'':'s'} disponible{options.length===1?'':'s'}</p></div>
}

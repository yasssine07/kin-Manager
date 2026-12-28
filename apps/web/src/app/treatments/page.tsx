'use client';

import {Localized} from '@/components/language-provider';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Shell from '@/components/shell';
import { request } from '@/lib';

const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fullName = (patient: any) => `${patient?.firstName || ''} ${patient?.lastName || ''}`.trim();
const sessionDate = (value: string) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });

export default function PresencePage() {
  const [todayAppointments, setTodayAppointments] = useState<any[]>([]);
  const [todayAttendance,setTodayAttendance]=useState<any[]>([]);
  const [therapists,setTherapists]=useState<any[]>([]);
  const [arrivalPatient, setArrivalPatient] = useState<any>(null);
  const [arrivalError, setArrivalError] = useState('');
  const [arrivalNotice, setArrivalNotice] = useState('');
  const [savingArrival, setSavingArrival] = useState(false);
  const [historyPatient, setHistoryPatient] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [refreshError, setRefreshError] = useState('');

  const todayRange = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start, end };
  }, []);

  const refreshToday = useCallback(async () => {
    try {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      const query = new URLSearchParams({ from: start.toISOString(), to: end.toISOString() });
      const [appointments,attendance,activeTherapists] = await Promise.all([request(`/appointments?${query}`),request(`/presence?${query}`),request('/therapists').catch(()=>[])]);
      setTodayAppointments(appointments);setTodayAttendance(attendance);setTherapists(activeTherapists);
      setRefreshError('');
    } catch (error: any) { setRefreshError(error.message || 'Impossible de charger les présences du jour.'); }
  }, []);

  useEffect(() => {
    refreshToday();
    const onFocus = () => refreshToday();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshToday]);

  const confirmedToday = todayAttendance;
  const scheduledToday = todayAppointments.filter((appointment) => appointment.status === 'SCHEDULED');

  async function registerArrival(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setArrivalError('');
    setArrivalNotice('');
    if (!arrivalPatient) { setArrivalError('Recherchez et sélectionnez un patient.'); return; }

    const existing = todayAppointments.find((appointment) => appointment.patientId === arrivalPatient.id && ['SCHEDULED', 'CONFIRMED'].includes(appointment.status));
    const already = todayAttendance.find((attendance) => attendance.patientId === arrivalPatient.id);
    if (already || existing?.checkedInAt) { setArrivalNotice('Arrivee de ' + fullName(arrivalPatient) + ' deja enregistree.'); return; }

    setSavingArrival(true);
    try {
      await request('/presence', { method: 'POST', body: JSON.stringify({ patientId: arrivalPatient.id, ...(existing ? { appointmentId: existing.id } : {}) }) });
      setArrivalNotice(existing ? 'Arrivee enregistree pour ' + fullName(arrivalPatient) + ' avec ' + (existing.therapist?.firstName || '') + ' ' + (existing.therapist?.lastName || '') + '.' : 'Arrivee enregistree pour ' + fullName(arrivalPatient) + '. Le kinesitherapeute pourra etre affecte plus tard.');
      setArrivalPatient(null);
      await refreshToday();
    } catch (error: any) { setArrivalError(error.message || 'Impossible d’enregistrer cette arrivée.'); }
    finally { setSavingArrival(false); }
  }
  async function loadHistory(patient: any) {
    setHistoryPatient(patient);
    setSessions([]);
    setHistoryError('');
    setLoadingHistory(true);
    try {
      const [detail, appointments] = await Promise.all([
        request(`/patients/${patient.id}`),
        request(`/appointments?${new URLSearchParams({ patientId: patient.id, status: 'COMPLETED' })}`),
      ]);
      const planSessions = (detail.treatmentPlans || []).flatMap((plan: any) => (plan.sessions || [])
        .filter((session: any) => session.completed)
        .map((session: any) => ({ ...session, title: plan.diagnosis || 'Séance de kinésithérapie' })));
      const appointmentIds = new Set(planSessions.map((session: any) => session.appointmentId).filter(Boolean));
      const completedAppointments = appointments
        .filter((appointment: any) => !appointmentIds.has(appointment.id))
        .map((appointment: any) => ({
          id: `appointment-${appointment.id}`,
          sessionDate: appointment.startAt,
          title: appointment.treatmentType || appointment.reason || 'Séance de kinésithérapie',
          therapist: appointment.therapist,
          completed: true,
        }));
      setSessions([...planSessions, ...completedAppointments].sort((a: any, b: any) => new Date(b.sessionDate).getTime() - new Date(a.sessionDate).getTime()));
    } catch (error: any) { setHistoryError(error.message || 'Impossible de charger l’historique de ce patient.'); }
    finally { setLoadingHistory(false); }
  }

  return <Localized>{<Shell>
    <div className="mb-6"><div className="mb-2 inline-flex items-center gap-2 rounded-full bg-[#e9f5f3] px-3 py-1 text-xs font-semibold text-teal"><span className="h-2 w-2 rounded-full bg-teal"/>Accueil et suivi</div><h1 className="text-3xl font-bold tracking-tight">Présences au cabinet</h1><p className="mt-2 text-sm text-muted">Enregistrez les arrivées et retrouvez les séances réalisées par patient.</p></div>

    {refreshError && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{refreshError}</div>}
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <article className="rounded-2xl border border-line bg-white p-4 shadow-sm"><div className="text-xs font-medium text-muted">Rendez-vous aujourd’hui</div><div className="mt-2 text-2xl font-bold">{todayAppointments.length}</div></article>
      <article className="rounded-2xl border border-line bg-white p-4 shadow-sm"><div className="text-xs font-medium text-muted">Présences confirmées</div><div className="mt-2 text-2xl font-bold text-teal">{confirmedToday.length}</div></article>
      <article className="rounded-2xl border border-line bg-white p-4 shadow-sm"><div className="text-xs font-medium text-muted">Patients attendus</div><div className="mt-2 text-2xl font-bold">{scheduledToday.length}</div></article>
    </div>

    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <section className="rounded-2xl border border-line bg-white p-5 shadow-card md:p-6">
        <div className="mb-5"><h2 className="font-bold">Enregistrer une arrivée</h2><p className="mt-1 text-xs text-muted">Sélectionnez un patient ayant déjà un rendez-vous aujourd’hui. Son kinésithérapeute vient de ce rendez-vous.</p></div>
        {arrivalNotice && <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{arrivalNotice}</div>}
        {arrivalError && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{arrivalError}</div>}
        <form onSubmit={registerArrival} className="space-y-4">
          <PatientSearch label="Patient (nom, code patient ou identifiant)" status="ACTIVE" selected={arrivalPatient} onSelect={setArrivalPatient}/>
          <button disabled={savingArrival || !arrivalPatient} className="rounded-xl bg-[#087c73] px-5 py-3 text-sm font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50">{savingArrival ? 'Enregistrement…' : 'Enregistrer la présence'}</button>
        </form>
      </section>

      <section className="rounded-2xl border border-line bg-white p-5 shadow-card md:p-6">
        <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="font-bold">Agenda du jour</h2><p className="mt-1 text-xs capitalize text-muted">{todayRange.start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div><a href="/appointments" className="text-xs font-semibold text-teal">Ouvrir l’agenda →</a></div>
        {todayAppointments.length ? <div className="divide-y divide-line">{todayAppointments.map((appointment) => <div key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><div className="truncate text-sm font-semibold">{fullName(appointment.patient)}</div><div className="mt-1 text-xs text-muted">{new Date(appointment.startAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · {appointment.therapist?.firstName} {appointment.therapist?.lastName} · {appointment.treatmentType}</div><div className="mt-1 font-mono text-[10px] text-muted">{appointment.patient?.patientCode}</div></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${appointment.status === 'CONFIRMED' ? 'bg-emerald-50 text-emerald-700' : appointment.status === 'COMPLETED' ? 'bg-slate-100 text-slate-600' : appointment.status === 'CANCELLED' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>{appointment.status === 'CONFIRMED' ? 'Présent·e' : appointment.status === 'COMPLETED' ? 'Terminé' : appointment.status === 'CANCELLED' ? 'Annulé' : appointment.status === 'NO_SHOW' ? 'Absent' : 'Attendu'}</span></div>)}</div> : <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-muted">Aucun rendez-vous dans l’agenda aujourd’hui.</div>}
      </section>
    </div>

    <section className="mt-5 rounded-2xl border border-line bg-white p-5 shadow-card md:p-6"><div className="mb-4"><h2 className="font-bold">Arrivals recorded</h2><p className="mt-1 text-xs text-muted">Later assignments are recorded in history. Scheduled appointments keep their original physiotherapist.</p></div>{todayAttendance.length?<div className="divide-y divide-line">{todayAttendance.map((attendance:any)=><div key={attendance.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><div className="text-sm font-semibold">{fullName(attendance.patient)}</div><div className="mt-1 text-xs text-muted">{new Date(attendance.arrivedAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})} ? {attendance.appointment?'Rendez-vous planifi?':'Sans rendez-vous'} ? Pr?sent</div></div>{attendance.appointment?<div className="text-xs text-muted">Kin?sith?rapeute planifi? : {attendance.therapist?.firstName} {attendance.therapist?.lastName}</div>:<label className="min-w-56"><span className="label">Assign physiotherapist (optional)</span><select className="field py-2" value={attendance.therapistId||''} onChange={async(event)=>{try{await request('/presence/'+attendance.id+'/assignment',{method:'PATCH',body:JSON.stringify({therapistId:event.target.value||null})});await refreshToday()}catch(error:any){setRefreshError(error.message)}}}><option value="">Non affect?</option>{therapists.map((therapist:any)=><option key={therapist.id} value={therapist.id}>{therapist.firstName} {therapist.lastName}</option>)}</select></label>}</div>)}</div>:<div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">No arrivals recorded today.</div>}</section>

    <section className="mt-5 rounded-2xl border border-line bg-white p-5 shadow-card md:p-6">
      <div className="mb-5"><h2 className="font-bold">Historique des séances réalisées</h2><p className="mt-1 text-xs text-muted">Recherchez par nom, code patient ou identifiant pour afficher toutes les séances terminées.</p></div>
      <div className="max-w-xl"><PatientSearch label="Rechercher un patient" status="ALL" selected={historyPatient} onSelect={loadHistory}/></div>
      {historyError && <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{historyError}</div>}
      {historyPatient && <div className="mt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f6f9f8] p-3"><div><div className="text-sm font-bold">{fullName(historyPatient)}</div><div className="mt-1 font-mono text-[11px] text-muted">Code patient : {historyPatient.patientCode} · ID : {historyPatient.id}</div></div><a href={`/patients/${historyPatient.id}`} className="text-xs font-semibold text-teal">Ouvrir le dossier →</a></div>
        {loadingHistory ? <div className="py-8 text-center text-sm text-muted">Chargement de l’historique…</div> : sessions.length ? <><div className="mb-3 text-xs text-muted">{sessions.length} séance{sessions.length > 1 ? 's' : ''} terminée{sessions.length > 1 ? 's' : ''}</div><div className="divide-y divide-line rounded-xl border border-line">{sessions.map((session) => <article key={session.id} className="flex flex-wrap items-start justify-between gap-3 p-4"><div><div className="text-sm font-semibold">{session.title}</div><div className="mt-1 text-xs text-muted">{sessionDate(session.sessionDate)}</div>{session.progressNotes && <p className="mt-2 whitespace-pre-wrap text-xs text-muted">{session.progressNotes}</p>}</div><div className="text-right text-xs text-muted">{session.therapist ? `${session.therapist.firstName} ${session.therapist.lastName}` : 'Kinésithérapeute non renseigné'}<div className="mt-1 font-semibold text-emerald-700">Terminée</div></div></article>)}</div></> : <div className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">Aucune séance terminée trouvée pour ce patient.</div>}
      </div>}
    </section>
  </Shell>}</Localized>;
}

function PatientSearch({ label, status, selected, onSelect }: { label: string; status: 'ACTIVE' | 'ALL'; selected: any; onSelect: (patient: any) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const value = query.trim();
    if (selected || value.length < 2) { setResults([]); setLoading(false); setError(''); return; }
    setLoading(true);
    const timer = setTimeout(() => {
      request(`/patients?${new URLSearchParams({ q: value, status })}`)
        .then((patients: any[]) => { setResults(patients); setError(''); })
        .catch((reason: any) => setError(reason.message || 'Recherche impossible.'))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, selected, status]);

  return <Localized>{<div>
    <label className="label">{label}</label>
    {selected ? <div className="flex items-center justify-between gap-3 rounded-xl border border-teal/20 bg-[#f5fbf9] p-3"><div className="min-w-0"><div className="truncate text-sm font-semibold">{fullName(selected)}</div><div className="mt-1 truncate font-mono text-[10px] text-muted">{selected.patientCode} · {selected.id}</div></div><button type="button" onClick={() => { onSelect(null); setQuery(''); }} className="shrink-0 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-teal">Changer</button></div> : <><input value={query} onChange={(event) => setQuery(event.target.value)} className="field" placeholder="Nom, code PAT-… ou identifiant" autoComplete="off"/><div className="mt-1 text-[11px] text-muted">Saisissez au moins 2 caractères.</div>{error && <div role="alert" className="mt-2 text-xs text-red-700">{error}</div>}{loading && <div className="mt-2 text-xs text-muted">Recherche…</div>}{!loading && query.trim().length >= 2 && !results.length && !error && <div className="mt-2 text-xs text-muted">Aucun patient trouvé.</div>}{results.length > 0 && <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-line">{results.map((patient) => <button key={patient.id} type="button" onClick={() => { onSelect(patient); setQuery(''); setResults([]); }} className="block w-full border-b border-line px-3 py-2.5 text-left last:border-0 hover:bg-[#f6faf9]"><span className="block text-sm font-semibold">{fullName(patient)}</span><span className="mt-0.5 block font-mono text-[10px] text-muted">{patient.patientCode} · {patient.id}</span></button>)}</div>}</>}
  </div>}</Localized>;
}

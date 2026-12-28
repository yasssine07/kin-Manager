'use client';

import {Localized} from '@/components/language-provider';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Shell from '@/components/shell';
import { money, request } from '@/lib';

type Tab = 'payments' | 'invoices' | 'expenses';
type InvoiceFilter = 'all' | 'pending' | 'overdue' | 'paid';
const methods = ['CASH', 'BANK_TRANSFER', 'CARD', 'INSURANCE', 'OTHER'];
const dateLabel = (value?: string) => value ? new Date(value).toLocaleDateString('fr-FR') : '—';
const remainingOf = (invoice: any) => Math.max(0, Number(invoice.total) - Number(invoice.paid || 0));

function invoiceStatus(invoice: any, today = new Date()) {
  const remaining = remainingOf(invoice);
  if (remaining <= 0.0005) return 'paid';
  if (invoice.dueAt && new Date(invoice.dueAt) < new Date(today.getFullYear(), today.getMonth(), today.getDate())) return 'overdue';
  if (Number(invoice.paid || 0) > 0) return 'partial';
  return 'pending';
}

function FinanceChart({ summary }: { summary: {paymentMonths:any[];expenseMonths:any[]} }) {
  const months = useMemo(() => Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - (5 - index));
    const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
    const amountFor=(items:any[])=>Number(items.find(item=>item.month===key)?.amount||0);
    return { label: date.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''), income: amountFor(summary.paymentMonths), expense: amountFor(summary.expenseMonths) };
  }), [summary]);
  const max = Math.max(1, ...months.flatMap((month) => [month.income, month.expense]));
  const x = (index: number) => 44 + index * 112;
  const y = (amount: number) => 168 - (amount / max) * 138;
  const incomePath = months.map((month, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(month.income)}`).join(' ');
  const expensePath = months.map((month, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(month.expense)}`).join(' ');
  return <Localized>{<div className="rounded-2xl border border-line bg-white p-5 shadow-card md:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-bold">Évolution de la trésorerie</h2><p className="mt-1 text-xs text-muted">Encaissements et dépenses des six derniers mois</p></div><div className="flex gap-4 text-xs"><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-teal"/>Encaissements</span><span className="flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-[#f0a45d]"/>Dépenses</span></div></div>
    <div className="mt-5 overflow-hidden"><svg viewBox="0 0 640 210" role="img" aria-label="Courbe des encaissements et des dépenses mensuelles" className="h-56 w-full overflow-visible">
      {[0, 1, 2, 3].map((line) => <line key={line} x1="36" x2="604" y1={30 + line * 46} y2={30 + line * 46} stroke="#edf1f2" strokeWidth="1"/>)}
      <path d={incomePath} fill="none" stroke="#087c73" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      <path d={expensePath} fill="none" stroke="#f0a45d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      {months.map((month, index) => <g key={`${month.label}-${index}`}><circle cx={x(index)} cy={y(month.income)} r="4" fill="white" stroke="#087c73" strokeWidth="2"/><circle cx={x(index)} cy={y(month.expense)} r="4" fill="white" stroke="#f0a45d" strokeWidth="2"/><text x={x(index)} y="198" textAnchor="middle" fill="#728291" fontSize="11">{month.label}</text></g>)}
    </svg></div>
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{months.map((month, index) => <div key={`${month.label}-total-${index}`} className="rounded-lg bg-[#f8fafa] p-2.5"><div className="text-[11px] font-semibold capitalize text-muted">{month.label}</div><div className="mt-1 text-xs font-semibold text-[#087c73]">+{money(month.income)}</div><div className="text-xs text-[#bf6d28]">−{money(month.expense)}</div></div>)}</div>
  </div>}</Localized>;
}

export default function Finance() {
  const [tab, setTab] = useState<Tab>('payments');
  const [patients, setPatients] = useState<any[]>([]);
  const [data, setData] = useState<any>({ payments: [], invoices: [], expenses: [] });
  const [summary,setSummary]=useState<any>({paymentMonths:[],expenseMonths:[],receivables:0,overdueInvoices:0});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [invoiceFilter, setInvoiceFilter] = useState<InvoiceFilter>('all');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [paymentInvoiceId, setPaymentInvoiceId] = useState('');

  const refresh = useCallback(async () => {
    try {
      const now=new Date(),from=new Date(now.getFullYear(),now.getMonth()-5,1),to=new Date(now.getFullYear(),now.getMonth()+1,1);
      const [payments, invoices, expenses, patientList,financeSummary] = await Promise.all([request('/payments'), request('/invoices'), request('/expenses'), request('/patients'),request(`/finance/summary?${new URLSearchParams({from:from.toISOString(),to:to.toISOString()})}`)]);
      setData({ payments, invoices, expenses });
      setSummary(financeSummary);
      setPatients(patientList);
      setError('');
    } catch (e: any) { setError(e.message || 'Impossible de charger les données financières.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const activeInvoice = data.invoices.find((invoice: any) => invoice.id === paymentInvoiceId);
  const metrics = useMemo(() => {
    const now = new Date();
    const monthKey=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
    const monthlyPayments=Number(summary.paymentMonths.find((item:any)=>item.month===monthKey)?.amount||0),monthlyExpenses=Number(summary.expenseMonths.find((item:any)=>item.month===monthKey)?.amount||0);
    const receivables=Number(summary.receivables||0),overdue=Number(summary.overdueInvoices||0);
    return { monthlyPayments, monthlyExpenses, net: monthlyPayments - monthlyExpenses, receivables, overdue };
  }, [summary]);

  const visibleInvoices = useMemo(() => data.invoices.filter((invoice: any) => {
    const status = invoiceStatus(invoice);
    const statusMatches = invoiceFilter === 'all' || (invoiceFilter === 'pending' ? status === 'pending' || status === 'partial' : status === invoiceFilter);
    const query = invoiceSearch.trim().toLocaleLowerCase('fr-FR');
    const patientName = `${invoice.patient?.firstName || ''} ${invoice.patient?.lastName || ''}`.toLocaleLowerCase('fr-FR');
    return statusMatches && (!query || `${invoice.number} ${patientName}`.toLocaleLowerCase('fr-FR').includes(query));
  }), [data.invoices, invoiceFilter, invoiceSearch]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values: any = Object.fromEntries(new FormData(form).entries());
    setBusy(true);
    setError('');
    try {
      if (tab === 'payments') {
        values.amount = Number(values.amount);
        if (activeInvoice) {
          await request(`/invoices/${activeInvoice.id}/payments`, { method: 'POST', body: JSON.stringify({ amount: values.amount, method: values.method }) });
        } else {
          await request('/payments', { method: 'POST', body: JSON.stringify(values) });
        }
      } else if (tab === 'invoices') {
        values.total = Number(values.total);
        if (!values.dueAt) delete values.dueAt;
        await request('/invoices', { method: 'POST', body: JSON.stringify(values) });
      } else {
        values.amount = Number(values.amount);
        await request('/expenses', { method: 'POST', body: JSON.stringify(values) });
      }
      form.reset();
      setPaymentInvoiceId('');
      await refresh();
    } catch (e: any) { setError(e.message || 'L’enregistrement a échoué.'); }
    finally { setBusy(false); }
  }

  const tabs: [Tab, string][] = [['payments', 'Encaissements'], ['invoices', 'Factures'], ['expenses', 'Dépenses']];
  const invoiceFilters: [InvoiceFilter, string][] = [['all', 'Toutes'], ['pending', 'À régler'], ['overdue', 'En retard'], ['paid', 'Réglées']];
  const cards = [
    { label: 'Encaissé ce mois', value: money(metrics.monthlyPayments), note: 'Paiements reçus', tone: 'text-[#087c73]' },
    { label: 'Dépenses ce mois', value: money(metrics.monthlyExpenses), note: 'Charges enregistrées', tone: 'text-[#bf6d28]' },
    { label: 'Solde du mois', value: money(metrics.net), note: 'Encaissements − dépenses', tone: metrics.net >= 0 ? 'text-[#087c73]' : 'text-red-600' },
    { label: 'Reste à encaisser', value: money(metrics.receivables), note: `${metrics.overdue} facture${metrics.overdue > 1 ? 's' : ''} en retard`, tone: 'text-[#172c3c]' },
  ];

  return <Localized>{<Shell>
    <div className="mb-6"><h1 className="text-2xl font-bold">Finances</h1><p className="mt-1 text-sm text-muted">Suivez les encaissements, les factures et les dépenses du cabinet.</p></div>
    {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}

    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map((card) => <div key={card.label} className="rounded-2xl border border-line bg-white p-4 shadow-card"><div className="text-xs font-semibold text-muted">{card.label}</div><div className={`mt-2 text-xl font-bold ${card.tone}`}>{card.value}</div><div className="mt-1 text-xs text-muted">{card.note}</div></div>)}</div>
    <div className="mb-5"><FinanceChart summary={summary}/></div>

    <div className="mb-5 flex gap-2 border-b border-line">{tabs.map(([key, label]) => <button key={key} onClick={() => setTab(key)} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === key ? 'border-teal text-teal' : 'border-transparent text-muted'}`}>{label}</button>)}</div>

    <form onSubmit={submit} className="mb-5 rounded-2xl border border-line bg-white p-5 shadow-card">
      <div className="mb-4 font-bold">{tab === 'payments' ? 'Enregistrer un encaissement' : tab === 'invoices' ? 'Créer une facture' : 'Enregistrer une dépense'}</div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tab === 'expenses' ? <label><span className="label">Catégorie *</span><input name="category" required maxLength={80} className="field" placeholder="Loyer, matériel…"/></label> : tab === 'payments' && <label><span className="label">Facture à régler</span><select value={paymentInvoiceId} onChange={(event) => setPaymentInvoiceId(event.target.value)} className="field"><option value="">Paiement sans facture</option>{data.invoices.filter((invoice: any) => remainingOf(invoice) > 0.0005).map((invoice: any) => <option key={invoice.id} value={invoice.id}>{invoice.number} · {invoice.patient?.firstName} {invoice.patient?.lastName} · {money(remainingOf(invoice))}</option>)}</select></label>}
        {tab === 'payments' && (activeInvoice ? <div><span className="label">Patient</span><div className="rounded-lg bg-[#f8fafa] px-3 py-2.5 text-sm font-medium">{activeInvoice.patient?.firstName} {activeInvoice.patient?.lastName}</div></div> : <label><span className="label">Patient *</span><select name="patientId" required className="field"><option value="">Sélectionner un patient</option>{patients.map((patient: any) => <option key={patient.id} value={patient.id}>{patient.firstName} {patient.lastName}</option>)}</select></label>)}
        {tab !== 'invoices' ? <label><span className="label">Montant (TND) *</span><input type="number" min="0.001" max={activeInvoice ? remainingOf(activeInvoice).toFixed(3) : undefined} step="0.001" name="amount" required className="field" placeholder="0,000"/></label> : <><label><span className="label">Patient *</span><select name="patientId" required className="field"><option value="">Sélectionner un patient</option>{patients.map((patient: any) => <option key={patient.id} value={patient.id}>{patient.firstName} {patient.lastName}</option>)}</select></label><label><span className="label">Montant total (TND) *</span><input type="number" min="0.001" step="0.001" name="total" required className="field" placeholder="0,000"/></label></>}
        {tab === 'payments' && <label><span className="label">Mode de paiement *</span><select name="method" required className="field">{methods.map((method) => <option key={method} value={method}>{method === 'CASH' ? 'Espèces' : method === 'BANK_TRANSFER' ? 'Virement' : method === 'CARD' ? 'Carte bancaire' : method === 'INSURANCE' ? 'Assurance' : 'Autre'}</option>)}</select></label>}
        {tab === 'invoices' && <label><span className="label">Date d’échéance</span><input type="date" name="dueAt" className="field"/></label>}
        {tab === 'expenses' && <label><span className="label">Description *</span><input name="description" required maxLength={240} className="field" placeholder="Détail de la dépense"/></label>}
      </div>
      {activeInvoice && tab === 'payments' && <p className="mt-3 text-xs text-muted">Reste dû sur {activeInvoice.number} : <strong>{money(remainingOf(activeInvoice))}</strong>. Le règlement sera rattaché à cette facture.</p>}
      <button disabled={busy || loading} className="mt-4 rounded-lg bg-teal px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
    </form>

    {tab === 'invoices' && <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div className="flex flex-wrap gap-2">{invoiceFilters.map(([key, label]) => <button key={key} onClick={() => setInvoiceFilter(key)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${invoiceFilter === key ? 'bg-teal text-white' : 'border border-line bg-white text-muted'}`}>{label}{key === 'overdue' ? ` (${metrics.overdue})` : ''}</button>)}</div><input aria-label="Rechercher une facture ou un patient" value={invoiceSearch} onChange={(event) => setInvoiceSearch(event.target.value)} className="field sm:max-w-xs" placeholder="Rechercher une facture…"/></div>}

    <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-card"><table className="w-full text-left text-sm">
      <thead className="bg-[#fafcfc] text-[11px] uppercase text-muted"><tr>{(tab === 'payments' ? ['Patient', 'Montant', 'Mode', 'Date', 'Facture'] : tab === 'invoices' ? ['Facture', 'Patient', 'Total', 'Part patient', 'Part assurance', 'Regle', 'Reste du', 'Emise', 'Echeance', 'Etat', 'Actions'] : ['Catégorie', 'Description', 'Montant', 'Date']).map((heading) => <th key={heading} className="whitespace-nowrap px-5 py-3">{heading}</th>)}</tr></thead>
      <tbody className="divide-y divide-line">
        {(tab === 'invoices' ? visibleInvoices : data[tab] || []).map((item: any) => <tr key={item.id}>
          {tab === 'payments' ? <><td className="whitespace-nowrap px-5 py-3">{item.patient?.firstName} {item.patient?.lastName}</td><td className="whitespace-nowrap px-5 py-3 font-semibold">{money(item.amount)}</td><td className="whitespace-nowrap px-5 py-3">{item.method === 'CASH' ? 'Espèces' : item.method === 'BANK_TRANSFER' ? 'Virement' : item.method === 'CARD' ? 'Carte' : item.method === 'INSURANCE' ? 'Assurance' : 'Autre'}</td><td className="whitespace-nowrap px-5 py-3">{dateLabel(item.paidAt)}</td><td className="whitespace-nowrap px-5 py-3">{item.invoice?.number || '—'}</td></> : tab === 'invoices' ? <><td className="whitespace-nowrap px-5 py-3 font-semibold">{item.number}</td><td className="whitespace-nowrap px-5 py-3">{item.patient?.firstName} {item.patient?.lastName}</td><td className="whitespace-nowrap px-5 py-3">{money(item.total)}</td><td className="whitespace-nowrap px-5 py-3"><div>{money(item.patientShare)}</div><div className="text-[10px] text-muted">Reste : {money(item.patientBalance)}</div></td><td className="whitespace-nowrap px-5 py-3"><div>{money(item.insuranceShare)}</div><div className="text-[10px] text-muted">Reste : {money(item.insuranceBalance)}</div></td><td className="whitespace-nowrap px-5 py-3">{money(item.paid)}</td><td className="whitespace-nowrap px-5 py-3 font-semibold">{money(remainingOf(item))}</td><td className="whitespace-nowrap px-5 py-3">{dateLabel(item.issuedAt)}</td><td className="whitespace-nowrap px-5 py-3">{dateLabel(item.dueAt)}</td><td className="whitespace-nowrap px-5 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${invoiceStatus(item) === 'paid' ? 'bg-emerald-50 text-emerald-700' : invoiceStatus(item) === 'overdue' ? 'bg-red-50 text-red-700' : invoiceStatus(item) === 'partial' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{invoiceStatus(item) === 'paid' ? 'Réglée' : invoiceStatus(item) === 'overdue' ? 'En retard' : invoiceStatus(item) === 'partial' ? 'Partielle' : 'À régler'}</span></td><td className="whitespace-nowrap px-5 py-3"><div className="flex gap-3"><a className="font-semibold text-teal" href={`/invoices/${item.id}`}>Voir / imprimer</a>{remainingOf(item) > 0.0005 && <button className="font-semibold text-teal" onClick={() => { setPaymentInvoiceId(item.id); setTab('payments'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Encaisser</button>}</div></td></> : <><td className="whitespace-nowrap px-5 py-3">{item.category}</td><td className="px-5 py-3">{item.description}</td><td className="whitespace-nowrap px-5 py-3 font-semibold">{money(item.amount)}</td><td className="whitespace-nowrap px-5 py-3">{dateLabel(item.incurredAt)}</td></>}
        </tr>)}
        {!loading && !(tab === 'invoices' ? visibleInvoices : data[tab] || []).length && <tr><td colSpan={tab === 'invoices' ? 11 : 5} className="px-5 py-10 text-center text-sm text-muted">{tab === 'invoices' && (invoiceSearch || invoiceFilter !== 'all') ? 'Aucune facture ne correspond à ces filtres.' : 'Aucun enregistrement pour le moment.'}</td></tr>}
        {loading && <tr><td colSpan={tab === 'invoices' ? 11 : 9} className="px-5 py-10 text-center text-sm text-muted">Chargement des données…</td></tr>}
      </tbody>
    </table></div>
  </Shell>}</Localized>;
}

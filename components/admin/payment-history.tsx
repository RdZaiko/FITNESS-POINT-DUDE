"use client";

import { useEffect, useState } from "react";
import { Download, Search } from "lucide-react";
import { apiJson, downloadCsv, inr } from "@/components/admin/admin-data";

type Payment={id:string;amount:number;payment_method:string;paid_on:string;paid_at:string;reference:string;fee:{description:string;member:{full_name:string;member_code:string}|null}|null};
export function PaymentHistory(){
  const[payments,setPayments]=useState<Payment[]>([]);const[from,setFrom]=useState("");const[to,setTo]=useState("");const[search,setSearch]=useState("");const[loading,setLoading]=useState(true);const[error,setError]=useState("");
  useEffect(()=>{let cancelled=false;const params=new URLSearchParams();if(from)params.set("from",from);if(to)params.set("to",to);apiJson<{payments:Payment[]}>(`/api/admin/payments?${params}`).then(data=>{if(!cancelled){setPayments(data.payments);setError("");}}).catch(e=>{if(!cancelled)setError((e as Error).message);}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[from,to]);
  const visible=payments.filter(p=>[p.fee?.member?.full_name??"",p.fee?.member?.member_code??"",p.fee?.description??"",p.reference,p.payment_method].some(v=>v.toLocaleLowerCase().includes(search.toLocaleLowerCase())));
  const total=visible.reduce((sum,p)=>sum+Number(p.amount),0);
  function exportReport(){downloadCsv("fitness-point-payment-history.csv",[["Payment ID","Date","Recorded at","Member","Member code","Fee","Amount INR","Method","Reference"],...visible.map(p=>[p.id,p.paid_on,new Date(p.paid_at).toLocaleTimeString("en-IN"),p.fee?.member?.full_name??"",p.fee?.member?.member_code??"",p.fee?.description??"",Number(p.amount).toFixed(2),p.payment_method,p.reference])]);}
  return <>
    <div className="admin-page-heading"><div><p className="admin-kicker">COLLECTIONS LEDGER</p><h1>Payment history</h1><p>Review recorded fees, methods and transaction references.</p></div><button className="admin-button admin-button-quiet" onClick={exportReport} disabled={!visible.length}><Download size={16}/> Export CSV</button></div>
    {error&&<div className="admin-notice admin-notice-error" role="alert">{error}</div>}
    <div className="admin-payment-total"><span>Payments in view</span><strong>{inr(total)}</strong><small>{visible.length} transaction{visible.length===1?"":"s"}</small></div>
    <section className="admin-panel admin-table-panel"><div className="admin-toolbar"><label className="admin-date-control"><span>From</span><input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="admin-date-control"><span>To</span><input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><label className="admin-search"><Search size={16}/><input placeholder="Search member, fee or reference" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
      <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Member</th><th>Fee</th><th>Paid on</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead><tbody>{loading?<tr><td colSpan={6} className="admin-table-empty">Loading payment history…</td></tr>:visible.length===0?<tr><td colSpan={6} className="admin-table-empty">No payments match this date range.</td></tr>:visible.map(payment=><tr key={payment.id}><td><div className="admin-fee-cell"><b>{payment.fee?.member?.full_name??"Archived member"}</b><small>{payment.fee?.member?.member_code??""}</small></div></td><td>{payment.fee?.description??"—"}</td><td>{new Date(`${payment.paid_on}T12:00:00`).toLocaleDateString("en-IN")}<small className="admin-subamount">{new Date(payment.paid_at).toLocaleTimeString("en-IN",{hour:"2-digit",minute:"2-digit"})}</small></td><td><span className="admin-method-pill">{payment.payment_method.replaceAll("_"," ")}</span></td><td>{payment.reference||<span className="admin-muted">—</span>}</td><td><b>{inr(Number(payment.amount))}</b></td></tr>)}</tbody></table></div><p className="admin-table-footnote">The export includes only the rows currently loaded and matching the selected date range and search.</p>
    </section>
  </>;
}

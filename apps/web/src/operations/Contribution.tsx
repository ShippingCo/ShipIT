import {ReportPreferenceControl,type ReportPreference} from './SettingsPreferences';
import React,{useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {shipmentCostCategories,type ContributionFilter,type ContributionPage,type ContributionRow,type ContributionSnapshot} from '@shippingco/shared';
import type {ShipmentCostSource} from '../data-access/shipment-cost';
import {TextField,DateField} from '../components/m3/Input';
import {Msym} from '../components/m3/Icon';
import {formatMoney,formatKolkata} from './format';
import {businessDay,shiftDay,weekMonday} from './business-dates';
import {ApiFailure} from '../data-access/errors';
import {categoryIcon,categoryLabel} from './ShipmentCostEditor';
import './cost-report.css';

/* The profit answer first, in one big number, then where it came from.
   Hero card after 21st.dev "Breakdown Stat Card" (https://21st.dev/@dhxwhy/components/breakdown-stat-card)
   and the ranking after "Rank Bars" (https://21st.dev/@eugeneshilow/components/rank-bars), redrawn in OpenClaw tokens. */
const presets=[{value:'today',label:'Today'},{value:'week',label:'This week'},{value:'month',label:'This month'},{value:'lastmonth',label:'Last month'}] as const;
type Preset=typeof presets[number]['value']|'custom';
function rangeFor(preset:Preset){const today=businessDay(),first=today.slice(0,8)+'01';if(preset==='week')return {from:weekMonday(today),to:today};if(preset==='month')return {from:first,to:today};if(preset==='lastmonth'){const end=shiftDay(first,-1);return {from:end.slice(0,8)+'01',to:end};}return {from:today,to:today};}
const groupings=[{value:'courier',label:'Courier'},{value:'service',label:'Service'},{value:'customer',label:'Customer'},{value:'destination',label:'Destination'},{value:'period',label:'Day'}];
const big=(s:string)=>BigInt(s),sum=(...v:string[])=>v.reduce((n,x)=>n+big(x),0n).toString();
const short=(id:string)=>'#'+id.slice(-6);
const dayLabel=(day:string,year=false)=>formatKolkata(day+'T06:30:00.000Z',{day:'numeric',month:'short',...(year?{year:'numeric' as const}:{})});
const periodLabel=(from:string,to:string)=>from===to?dayLabel(from,true):`${dayLabel(from)} – ${dayLabel(to,true)}`;
/** The best profit figure there is for a set of totals, and how sure it is. */
function profitOf(t:{revenue_paise:string;actual_cost_paise:string;estimated_cost_paise:string;contribution_paise:string|null;estimated_contribution_paise:string|null}){
 if(t.contribution_paise!==null)return {value:t.contribution_paise,sure:'exact' as const};
 if(t.estimated_contribution_paise!==null)return {value:t.estimated_contribution_paise,sure:'estimate' as const};
 // Costs are missing, so the true profit can only be lower than revenue minus the costs we know.
 return {value:(big(t.revenue_paise)-big(t.actual_cost_paise)-big(t.estimated_cost_paise)).toString(),sure:'at-most' as const};
}
const profitText=(p:ReturnType<typeof profitOf>)=>(p.sure==='estimate'?'About ':p.sure==='at-most'?'At most ':'')+formatMoney(p.value);

export function Contribution({source,locked,canExport,franchises,preference,capture,saved,inspect,addCost}:{source:ShipmentCostSource;locked:boolean;canExport:boolean;franchises:{id:string;name:string}[];preference?:ReportPreference;capture:(filter:ContributionFilter)=>void;saved:ContributionPage|null;inspect:(id:string)=>void;addCost?:()=>void}){
 const [params,setParams]=useSearchParams(),id=params.get('contribution_snapshot'),asked=params.get('period');
 const [preset,setPreset]=useState<Preset>(asked==='lastmonth'?'lastmonth':asked==='today'||asked==='week'?asked:'month');
 const [from,setFrom]=useState(()=>rangeFor(preset).from),[to,setTo]=useState(()=>rangeFor(preset).to),[e,setE]=useState(''),[k,setK]=useState(''),[selected,setSelected]=useState([source.api.franchise]),[dimension,setDimension]=useState('courier'),[row,setRow]=useState<ContributionRow|null>(null),[page,setPage]=useState<ContributionPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);
 const [settingsVersion,setSettingsVersion]=useState<string|undefined>();
 const capturedId=useRef<string|null>(null),reads=useRef<AbortController|null>(null),detailHeading=useRef<HTMLHeadingElement>(null),detailOpener=useRef<HTMLButtonElement|null>(null),autoRun=useRef(false);
 useEffect(()=>{if(row)detailHeading.current?.focus();},[row]);
 useEffect(()=>{if(saved&&capturedId.current!==saved.snapshot.id){capturedId.current=saved.snapshot.id;setParams({contribution_snapshot:saved.snapshot.id});}},[saved,setParams]);
 useEffect(()=>{const abort=new AbortController();reads.current=abort;setBusy(false);setSettingsVersion(undefined);setPage(null);setRow(null);setNotice('');setError('');if(!id)return()=>abort.abort();setBusy(true);void source.page(id,0,abort.signal).then(p=>{if(abort.signal.aborted)return;setPage(p);setFrom(p.snapshot.filter.from_day);setTo(p.snapshot.filter.to_day);setPreset(presets.find(x=>{const r=rangeFor(x.value);return r.from===p.snapshot.filter.from_day&&r.to===p.snapshot.filter.to_day;})?.value??'custom');setSelected(p.snapshot.filter.franchise_ids);}).catch(err=>{if(!abort.signal.aborted)setError(err instanceof ApiFailure&&err.code==='REPORT_EXPIRED'?'This report has expired. Tap Show profit to work it out again.':'This report could not be opened. It may have expired, or your access changed.');}).finally(()=>{if(!abort.signal.aborted)setBusy(false);});return()=>abort.abort();},[source,id,revision]);
 const filter=(range={from,to}):ContributionFilter=>({from_day:range.from,to_day:range.to,sort:'confirmed_asc',effective_at:e.trim()||null,recorded_at:k.trim()||null,franchise_ids:selected,...(settingsVersion?{settings_version_id:settingsVersion}:{})});
 // Arriving from the Reports page means "show me": work the answer out once, without another tap.
 // It waits a tick so it is sent once, after every effect of the first render has settled (React runs them twice in development).
 useEffect(()=>{if(autoRun.current||id||locked||!asked)return;const t=window.setTimeout(()=>{autoRun.current=true;capture({from_day:from,to_day:to,sort:'confirmed_asc',effective_at:null,recorded_at:null,franchise_ids:selected});},0);return()=>window.clearTimeout(t);},[asked,id,locked,capture,from,to,selected]);
 const choose=(value:Preset)=>{setPreset(value);if(value==='custom')return;const range=rangeFor(value);setFrom(range.from);setTo(range.to);setError('');capture(filter(range));};
 const more=async()=>{const request=reads.current;if(!page||page.next_offset===null||!request)return;setBusy(true);setError('');try{const next=await source.page(page.snapshot.id,page.next_offset,request.signal);if(request.signal.aborted||source.api.scope.signal.aborted)return;if(next.rows.some(r=>page.rows.some(old=>old.id===r.id)))throw new Error('Repeated report page');setPage({...next,rows:[...page.rows,...next.rows]});}catch{if(!request.signal.aborted&&!source.api.scope.signal.aborted)setError('More parcels could not be loaded. Try again.');}finally{if(!request.signal.aborted&&!source.api.scope.signal.aborted)setBusy(false);}};
 const download=async()=>{const request=reads.current;if(!page||!request)return;setBusy(true);setError('');try{const r=await source.export(page.snapshot.id,request.signal);if(request.signal.aborted||source.api.scope.signal.aborted)return;const url=URL.createObjectURL(new Blob([r.csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download='shipment-contribution-'+r.snapshot.id+'.csv';document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('CSV downloaded.');}catch{if(!request.signal.aborted&&!source.api.scope.signal.aborted)setError('The CSV could not be downloaded. Your access may have changed, or the report expired.');}finally{if(!request.signal.aborted&&!source.api.scope.signal.aborted)setBusy(false);}};
 const groups=page?page.snapshot.groups.filter(g=>g.dimension===dimension).map(g=>({g,p:profitOf(g)})).sort((a,b)=>Number(big(b.p.value)-big(a.p.value))):[];
 const top=groups.reduce((n,x)=>big(x.p.value)>n?big(x.p.value):n,1n);
 return <section className="profit-report" aria-labelledby="contribution-title"><h2 id="contribution-title" className="workspace-visually-hidden">Profit</h2>
  <form className="profit-controls" onSubmit={event=>{event.preventDefault();setError('');capture(filter());}}><fieldset disabled={locked||busy}><legend className="workspace-visually-hidden">Period</legend>
   <div className="profit-periods" role="group" aria-label="Period">{presets.map(p=><button key={p.value} type="button" className={'profit-period'+(preset===p.value?' on':'')} aria-pressed={preset===p.value} onClick={()=>choose(p.value)}>{p.label}</button>)}<button type="button" className={'profit-period'+(preset==='custom'?' on':'')} aria-pressed={preset==='custom'} onClick={()=>choose('custom')}><Msym name="calendar_month"/>Pick dates</button></div>
   <button className="btn btn-filled profit-run"><Msym name="refresh"/>Show profit</button>
   {preset==='custom'&&<div className="profit-dates"><DateField label="From" value={from} onChange={setFrom} required/><DateField label="To" value={to} onChange={setTo} required/><span className="cost-note">Up to 31 days, India time.</span></div>}
   <details className="profit-more"><summary><Msym name="tune"/>More options{selected.length>1?` · ${selected.length} branches`:''}{e||k?' · cutoffs set':''}</summary>
    <div className="profit-more-body">
     <ReportPreferenceControl preference={preference} disabled={locked||busy||!!id} accept={(ids,version)=>{setSelected([...ids]);setSettingsVersion(version);}}/>{settingsVersion&&<p className="cost-note">Using your saved report scope ({settingsVersion}).</p>}
     <fieldset className="profit-branches"><legend>Branches to include</legend>{franchises.map(f=><label key={f.id} className="cost-check"><input type="checkbox" checked={selected.includes(f.id)} disabled={f.id===source.api.franchise} onChange={event=>{setSettingsVersion(undefined);setSelected(ids=>event.target.checked?[...ids,f.id]:ids.filter(id=>id!==f.id));}}/>{f.name}</label>)}</fieldset>
     <div className="profit-cutoffs"><TextField label="Effective cutoff E (UTC, optional)" value={e} onChange={setE} placeholder="2026-10-12T18:30:00.123456Z"/><TextField label="Recorded evidence cutoff K (UTC, optional)" value={k} onChange={setK} placeholder="2026-10-12T18:30:00.123456Z"/></div>
     <p className="cost-note">For accountants: paste the exact cutoffs of an earlier report to rebuild it. Leave them blank to use everything recorded up to now.</p>{(e||k)&&<button type="button" className="btn btn-text" onClick={()=>{setE('');setK('');}}>Clear the cutoffs</button>}
    </div>
   </details>
  </fieldset></form>
  {error&&<p className="cost-error" role="alert"><Msym name="error"/>{error}</p>}{notice&&<p className="cost-notice" role="status"><Msym name="check_circle"/>{notice}</p>}
  {id&&!page&&!busy&&<button className="btn btn-outlined" disabled={locked} onClick={()=>setRevision(n=>n+1)}>Try again</button>}
  {!page&&(busy||locked)&&!error&&<div className="profit-hero is-loading" role="status"><span className="profit-eyebrow">Working out your profit…</span><span className="profit-skeleton"/><span className="profit-skeleton short"/></div>}
  {!page&&!busy&&!locked&&!id&&<div className="profit-hero is-empty"><span className="profit-hero-icon"><Msym name="paid"/></span><div><strong>How much did your parcels make?</strong><p>Pick a period above and tap Show profit.</p></div></div>}
  {page&&<>
   <Hero snapshot={page.snapshot} canExport={canExport} disabled={locked||busy} download={()=>void download()} addCost={addCost}/>
   <section className="profit-card" aria-labelledby="profit-by-title">
    <div className="profit-card-head"><h3 id="profit-by-title">Profit by</h3><div className="profit-tabs" role="tablist" aria-label="Profit by">{groupings.map(g=><button key={g.value} type="button" role="tab" aria-selected={dimension===g.value} className={dimension===g.value?'on':undefined} onClick={()=>setDimension(g.value)}>{g.label}</button>)}</div></div>
    {groups.length===0||page.snapshot.count===0?<p className="cost-note">Nothing to show for this period.</p>:<ol className="rank-bars" aria-label={'Profit by '+(groupings.find(g=>g.value===dimension)?.label??dimension).toLowerCase()}>{groups.map(({g,p},n)=>{const v=big(p.value),width=v>0n?Math.max(3,Number(v*100n/top)):0;return <li key={g.value} className={n===0&&v>0n?'lead':undefined} style={{'--i':n} as React.CSSProperties}>
     <div className="rank-name"><strong>{dimension==='period'?dayLabel(g.value,true):g.value==='mixed'?'More than one courier':g.value}</strong><span>{g.count} parcel{g.count===1?'':'s'} · earned {formatMoney(g.revenue_paise)}</span></div>
     <div className="rank-track" aria-hidden="true"><span style={{width:width+'%'}}/></div>
     <div className={'rank-value'+(v<0n?' loss':'')}>{profitText(p)}{g.missing_count>0&&<small>{g.missing_count} missing a cost</small>}</div>
    </li>;})}</ol>}
   </section>
   <section className="profit-card" aria-labelledby="parcels-title">
    <div className="profit-card-head"><h3 id="parcels-title">Parcels</h3><span className="cost-note">Showing {page.rows.length} of {page.snapshot.count} parcels.</span></div>
    {page.snapshot.count===0&&<p role="status" className="cost-note">No parcels were booked in this period.</p>}
    <ul className="parcel-list">{page.rows.map(r=>{const p=profitOf(r),missing=shipmentCostCategories.filter(c=>r.coverage[c]==='missing');return <React.Fragment key={r.id}><li className={'parcel-item '+r.state+(row?.id===r.id?' open':'')}>
     <span className="parcel-icon"><Msym name={r.state==='actual'?'check_circle':r.state==='estimated'?'schedule':'warning'}/></span>
     <div className="parcel-main"><strong>Booking {short(r.id)}</strong><span>{[r.service,r.destination,formatKolkata(r.confirmed_at,{day:'numeric',month:'short'})].filter(Boolean).join(' · ')}</span></div>
     <span className={'cost-pill '+(r.state==='actual'?'good':r.state==='estimated'?'warn':'bad')}>{r.state==='actual'?'All costs in':r.state==='estimated'?'Some estimates':'Missing '+missing.map(c=>categoryLabel(c).toLowerCase()).join(', ')}</span>
     <div className="parcel-money"><span>Earned {formatMoney(r.revenue_paise)}</span><strong className={big(p.value)<0n?'loss':undefined}>{profitText(p)}</strong></div>
     <button type="button" className="btn btn-text" aria-label={'Details for booking '+r.id} disabled={locked||busy} onClick={event=>{detailOpener.current=event.currentTarget;setRow(r);}}>Details</button>
    </li>{row?.id===r.id&&<li className="parcel-detail-slot"><ParcelDetail row={row} heading={detailHeading} locked={locked} own={row.franchise_id===source.api.franchise} inspect={inspect} close={()=>{setRow(null);detailOpener.current?.focus();}}/></li>}</React.Fragment>;})}</ul>
    {page.next_offset!==null&&<button className="btn btn-outlined profit-more-rows" disabled={locked||busy} onClick={()=>void more()}>Show more parcels</button>}
   </section>
   <About snapshot={page.snapshot}/>
  </>}
 </section>;
}

function Hero({snapshot:s,canExport,disabled,download,addCost}:{snapshot:ContributionSnapshot;canExport:boolean;disabled:boolean;download:()=>void;addCost?:()=>void}){
 const t=s.totals,p=profitOf(t),spent=sum(t.actual_cost_paise,t.estimated_cost_paise),loss=big(p.value)<0n,margin=big(t.revenue_paise)>0n?Number(big(p.value)*1000n/big(t.revenue_paise))/10:null;
 const parts=[{key:'actual',label:'All costs in',n:t.actual_count},{key:'estimated',label:'Some estimates',n:t.estimated_count},{key:'missing',label:'Missing a cost',n:t.missing_count}];
 return <section className={'profit-hero'+(loss?' is-loss':'')} aria-label="Profit summary">
  <div className="profit-hero-top"><span className="profit-eyebrow"><Msym name="paid"/>{loss?'Loss':'Profit'} · {periodLabel(s.filter.from_day,s.filter.to_day)}</span>
   <button type="button" className="btn btn-outlined profit-download" disabled={disabled||!canExport} onClick={download}><Msym name="download"/>Download CSV</button></div>
  <p className="profit-figure t-figure">{profitText(p)}{margin!==null&&p.sure!=='at-most'&&<span className="profit-margin">{margin}% of what you earned</span>}</p>
  <p className="profit-sub">{t.count===0?'No parcels were booked in this period.':p.sure==='exact'?'Every parcel has its costs in, so this is final.':p.sure==='estimate'?'Some costs are still estimates, so this may change a little.':`Not final: ${t.missing_count} parcel${t.missing_count===1?' is':'s are'} missing a cost, so profit can only go down from here.`}</p>
  <dl className="profit-stats">
   <div><dt className="t-figure">Earned</dt><dd className="t-figure">{formatMoney(t.revenue_paise)}</dd><small>before tax</small></div>
   <div><dt className="t-figure">Spent</dt><dd className="t-figure">{formatMoney(spent)}</dd><small>{big(t.estimated_cost_paise)>0n?`${formatMoney(t.estimated_cost_paise)} estimated`:'on these parcels'}</small></div>
   <div><dt className="t-figure">Parcels</dt><dd className="t-figure">{t.count.toLocaleString('en-IN')}</dd><small>{t.actual_count} with all costs in</small></div>
  </dl>
  {t.count>0&&<div className="profit-coverage"><div className="profit-coverage-bar" aria-hidden="true">{parts.map(x=>x.n>0&&<span key={x.key} className={x.key} style={{flexGrow:x.n}}/>)}</div><ul>{parts.map(x=><li key={x.key} className={x.key}><i aria-hidden="true"/>{x.label} <strong>{x.n}</strong></li>)}</ul></div>}
  {t.missing_count>0&&<div className="profit-nudge"><Msym name="warning"/><span>Add the missing costs to see your real profit.</span>{addCost&&<button type="button" className="btn btn-filled" disabled={disabled} onClick={addCost}><Msym name="add"/>Add a cost</button>}</div>}
  {!canExport&&<p className="cost-note">Your role can see this report but not download it.</p>}
 </section>;
}

function ParcelDetail({row,heading,locked,own,inspect,close}:{row:ContributionRow;heading:React.RefObject<HTMLHeadingElement>;locked:boolean;own:boolean;inspect:(id:string)=>void;close:()=>void}){
 const p=profitOf(row);
 return <section className="profit-card parcel-detail" aria-label="Booking details">
  <div className="profit-card-head"><h3 ref={heading} tabIndex={-1} aria-label={'Booking '+row.id}>Booking {short(row.id)}</h3><button type="button" className="btn btn-text" aria-label="Close booking details" onClick={close}><Msym name="close"/>Close</button></div>
  <p className="cost-note">{[row.service??'Unknown service',row.destination??'unknown place',row.courier==='mixed'?'more than one courier':row.courier].join(' · ')} · booked {formatKolkata(row.confirmed_at)}</p>
  <dl className="profit-stats compact"><div><dt className="t-figure">Earned</dt><dd className="t-figure">{formatMoney(row.revenue_paise)}</dd></div><div><dt className="t-figure">Costs</dt><dd className="t-figure">{formatMoney(sum(row.actual_cost_paise,row.estimated_cost_paise))}</dd></div><div><dt className="t-figure">Profit</dt><dd className={'t-figure'+(big(p.value)<0n?' loss':'')}>{profitText(p)}</dd></div></dl>
  <ul className="parcel-costs">{shipmentCostCategories.map(cat=>{const costs=row.costs.filter(c=>c.category===cat),state=row.coverage[cat];return <li key={cat} className={state}>
   <span className="cost-card-icon"><Msym name={categoryIcon(cat)}/></span>
   <div><strong>{categoryLabel(cat)}</strong>{costs.length===0?<span>No cost added yet</span>:costs.map(c=><span key={c.source_id}>{c.state==='not_applicable'?'No charge':formatMoney(c.amount_paise)} · {c.verification==='native_applied'?'From an expense you recorded':'From a bill you added'}{c.state==='estimated'?' (estimate)':''}{c.revision_id&&<button type="button" className="btn btn-text" aria-label={'Cost history for '+c.source_id} disabled={locked||!own} onClick={()=>inspect(c.source_id)}>History</button>}</span>)}</div>
   <span className={'cost-pill '+(state==='missing'?'bad':state==='estimated'?'warn':'good')}>{state==='missing'?'Missing':state==='estimated'?'Estimate':state==='not_applicable'?'No charge':'In'}</span>
  </li>;})}</ul>
  {!own&&<p className="cost-note">Switch to this booking’s branch to open its cost history.</p>}
  <details className="profit-about inner"><summary>Technical details</summary><p>Booking {row.id} · customer {row.customer_id} · booking command {row.booking_command_id}</p><p>Charge reductions: {row.financial_change_ids.join(', ')||'none'} · dispatch: {row.dispatch_command_ids.join(', ')||'unknown'}</p>{row.costs.map(c=><p key={c.source_id}>{c.category} source {c.source_id} · revision {c.revision_id??'native'} · version {c.version} · {c.reference} · bill total {formatMoney(c.source_amount_paise)} · unassigned {formatMoney(c.remainder_paise)} · effective {c.effective_at} · recorded {c.recorded_at}{c.expense_root_id?` · expense ${c.expense_root_id}/${c.expense_head_id}/${c.expense_effect_id} · earning ${c.earning_id??'none'} · proof ${c.proof_id??'none'}`:''}</p>)}</details>
 </section>;
}

function About({snapshot:s}:{snapshot:ContributionSnapshot}){
 return <details className="profit-about"><summary><Msym name="info"/>About this report</summary>
  <p>Earned is what customers paid for these bookings, before tax. Spent is the courier, packing, delivery agent and payment costs added for them. Every parcel needs each of those, or a note that there was no charge.</p>
  <p>Report ID {s.id}</p><p>Made {formatKolkata(s.as_of)} · kept until {formatKolkata(s.expires_at)}</p><p>Cutoffs: effective E {s.effective_at} · recorded K {s.recorded_at} · definition {s.definition}</p>
  {s.shop_expenses.length>0&&<><p><strong>Shop expenses in this period ({s.shop_expenses.length})</strong>. These are counted when they happened, not per parcel, so they are not taken off the profit above.</p><ul>{s.shop_expenses.map(x=><li key={x.head_id}>{x.category} · {formatMoney(x.amount_paise)} on {formatKolkata(x.occurred_at)} · linked to parcels {formatMoney(x.attributed_paise)} · not linked {formatMoney(x.unallocated_paise)}</li>)}</ul></>}
 </details>;
}

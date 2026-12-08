import React,{useEffect,useId,useRef,useState} from 'react';
import type {ShipmentCostInput,ShipmentCostRevision,ShipmentCostSelectors,ShipmentCostCategory,ShipmentCostFinder} from '@shippingco/shared';
import {TextField,SelectField} from '../components/m3/Input';
import {Msym} from '../components/m3/Icon';
import {formatMoney,formatKolkata,rupeesToPaise,kolkataInputToInstant} from './format';
import './cost-report.css';

/* "Add a cost" on one screen: how much, what for, which bookings, and an optional note.
   Bookings are found by customer name or docket number, or a whole lot is added in one tap,
   and the amount is split evenly unless the user sets each share. Bill details are optional:
   a cost without a bill gets its own "no bill" number so the server's duplicate check still works.
   Structure from 21st.dev "Money Input" (https://21st.dev/@kuratlielia/components/money-input),
   "Stacked Chips Combobox" (https://21st.dev/@coss.com/components/p-combobox-20) and
   "Support Ticket Form" (https://21st.dev/@cnippet-dev/components/v-textarea-10), redrawn in the app's own CSS. */
export const costCategories:{value:ShipmentCostCategory;label:string;icon:string;hint:string}[]=[
 {value:'courier',label:'Courier',icon:'local_shipping',hint:'What the courier charged you'},
 {value:'packing',label:'Packing',icon:'inventory_2',hint:'Boxes, tape and bubble wrap'},
 {value:'agent',label:'Delivery agent',icon:'person',hint:'Pickup or delivery fee'},
 {value:'payment',label:'Payment fee',icon:'payments',hint:'UPI, card or cash-on-delivery charge'},
];
export const categoryLabel=(c:string)=>costCategories.find(x=>x.value===c)?.label??c;
export const categoryIcon=(c:string)=>costCategories.find(x=>x.value===c)?.icon??'receipt_long';
export type CostFinder=(q:string|null,lot:string|null,signal:AbortSignal)=>Promise<ShipmentCostFinder>;
const sources=[
 {value:'manual',label:'A bill or receipt',icon:'receipt_long'},
 {value:'applied_expense',label:'An expense I already recorded',icon:'history'},
 {value:'carrier_rate',label:'My courier rate card',icon:'receipt'},
 {value:'declaration',label:'No charge for this',icon:'block'},
];
type Found=ShipmentCostFinder['bookings'][number];
type Pick={id:string;title:string;detail:string;parcels:{id:string;docket:string}[];parcel:string;share:string};
const rupees=(s:string)=>`${BigInt(s)/100n}.${String(BigInt(s)%100n).padStart(2,'0')}`;
const short=(id:string)=>'#'+id.slice(-6);
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]!.toUpperCase()).join('')||'#';
const quickAdd=[50,100,500];
/** Now, as a Kolkata datetime-local value, so "Date paid" starts filled in. */
function nowInput(){const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()),g=(t:string)=>p.find(x=>x.type===t)?.value??'00';return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;}
/** A bill number for a cost with no bill, unique enough that two such costs never look like the same bill line. */
const noBillNumber=()=>'NB-'+Array.from(crypto.getRandomValues(new Uint8Array(4)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
/** Splits paise across n bookings so the shares add up exactly; the first ones take the odd paise. */
export function evenSplit(total:number,n:number){const base=Math.floor(total/n),odd=total-base*n;return Array.from({length:n},(_,i)=>base+(i<odd?1:0));}
function pickFrom(b:Found):Pick{
 const dockets=b.parcels.map(p=>p.docket),shown=dockets.slice(0,2).join(', ')+(dockets.length>2?` +${dockets.length-2}`:'');
 return {id:b.id,title:b.customer??'Booking '+short(b.id),detail:[shown,formatKolkata(b.confirmed_at,{day:'numeric',month:'short'}),b.lot?.name].filter(Boolean).join(' · '),parcels:b.parcels,parcel:'',share:''};
}

export function ShipmentCostEditor({selectors,find,original,locked,save,queue,cancel}:{selectors:ShipmentCostSelectors;find:CostFinder;original:ShipmentCostRevision|null;locked:boolean;save:(input:ShipmentCostInput,native:boolean)=>void;queue:(input:ShipmentCostInput)=>void;cancel:()=>void}){
 const ids=useId(),amountId=ids+'amount',noteId=ids+'note',pickTitle=ids+'pick';
 const [kind,setKind]=useState<string>(original?.evidence.kind??'manual'),[category,setCategory]=useState<ShipmentCostCategory>(original?.category??'courier'),[estimate,setEstimate]=useState(original?.state==='estimated'),[amount,setAmount]=useState(original?rupees(original.amount_paise):''),[at,setAt]=useState(original?'':nowInput()),[retain,setRetain]=useState(!!original),[note,setNote]=useState(''),[reference,setReference]=useState(original?.reference??''),[supplier,setSupplier]=useState(original?.evidence.supplier??''),[document,setDocument]=useState(original?.evidence.document??''),[line,setLine]=useState(original?.evidence.line??''),[expense,setExpense]=useState(original?.evidence.expense_head_id??''),[rate,setRate]=useState(original?.evidence.rate_import_id??''),[error,setError]=useState(''),[noBill]=useState(noBillNumber);
 const [picks,setPicks]=useState<Pick[]>(()=>(original?.allocations??[]).map(a=>{const known=selectors.bookings.find(b=>b.id===a.booking_id),parcels=(known?.parcels??(a.parcel_id?[a.parcel_id]:[])).map((id,i)=>({id,docket:`Parcel ${i+1}`}));return {id:a.booking_id,title:known?`${known.service??'Parcel'} to ${known.destination??'unknown place'}`:'Booking '+short(a.booking_id),detail:known?formatKolkata(known.confirmed_at,{day:'numeric',month:'short'})+' · '+short(a.booking_id):'Already on this cost',parcels,parcel:a.parcel_id??'',share:rupees(String(a.amount_paise))};}));
 const [split,setSplit]=useState<'even'|'custom'>(original?'custom':'even'),[mode,setMode]=useState<'search'|'lots'>('search'),[query,setQuery]=useState(''),[attempt,setAttempt]=useState(0);
 const [results,setResults]=useState<{phase:'loading'|'ready'|'error';term:string;data:ShipmentCostFinder|null}>({phase:'loading',term:'',data:null}),[lots,setLots]=useState<ShipmentCostFinder['lots']|null>(null),[lotBusy,setLotBusy]=useState('');
 const amountRef=useRef<HTMLInputElement>(null),headingRef=useRef<HTMLHeadingElement>(null),alive=useRef(new AbortController());
 useEffect(()=>{(amountRef.current??headingRef.current)?.focus();const life=new AbortController();alive.current=life;return ()=>life.abort();},[]);
 useEffect(()=>{const controller=new AbortController(),term=query.trim();setResults(r=>({...r,phase:'loading'}));
  const timer=setTimeout(()=>{find(term||null,null,controller.signal).then(data=>{if(controller.signal.aborted)return;setResults({phase:'ready',term,data});if(!term)setLots(data.lots);},()=>{if(!controller.signal.aborted)setResults(r=>({...r,phase:'error'}));});},term?250:0);
  return ()=>{clearTimeout(timer);controller.abort();};},[query,find,attempt]);

 const applied=selectors.expenses.find(e=>e.id===expense),isManual=kind==='manual',isRate=kind==='carrier_rate',isExpense=kind==='applied_expense',isNA=kind==='declaration',zeroApplied=isExpense&&applied?.amount_paise==='0';
 const total=isNA?0:isExpense?(applied?Number(applied.amount_paise):null):isRate?null:rupeesToPaise(amount),n=picks.length,shares=total!==null&&total!==undefined&&n?evenSplit(total,n):[];
 const allocated=picks.reduce((sum,p)=>sum+BigInt(rupeesToPaise(p.share)??0),0n),left=total!==null&&total!==undefined?BigInt(total)-allocated:0n;
 const needsNote=!!original||isNA,cat=categoryLabel(isRate?'courier':category),billNumber=document.trim(),paidTo=supplier.trim();
 const autoReason=isRate?'Courier estimate from the rate card':isExpense?`${cat} cost from a recorded expense`:billNumber?`${cat} bill ${billNumber} from ${paidTo||'an unnamed shop'}`:`${cat} cost added without a bill`;
 const autoReference=isManual&&billNumber?billNumber:isExpense?'Recorded '+cat.toLowerCase()+' expense':isRate?'Rate card estimate':isNA?'No charge':n?`${cat} for ${picks[0]!.title}${n>1?` and ${n-1} more`:''}`:`${cat} cost`;
 const picked=(id:string)=>picks.some(p=>p.id===id);
 const toggle=(b:Found)=>setPicks(list=>list.some(p=>p.id===b.id)?list.filter(p=>p.id!==b.id):isRate?[pickFrom(b)]:list.length>=100?list:[...list,pickFrom(b)]);
 const addLot=async(lot:ShipmentCostFinder['lots'][number])=>{setLotBusy(lot.id);setError('');try{const data=await find(null,lot.id,alive.current.signal);if(alive.current.signal.aborted)return;setPicks(list=>{const have=new Set(list.map(p=>p.id)),add=data.bookings.filter(b=>!have.has(b.id)).map(pickFrom);return isRate?(add[0]?[add[0]]:list):[...list,...add].slice(0,100);});setMode('search');}catch{if(!alive.current.signal.aborted)setError('That lot did not open. Try again.');}finally{if(!alive.current.signal.aborted)setLotBusy('');}};
 const setPick=(i:number,patch:Partial<Pick>)=>setPicks(list=>list.map((p,k)=>k===i?{...p,...patch}:p));
 const chooseSplit=(next:'even'|'custom')=>{if(next==='custom')setPicks(list=>list.map((p,i)=>({...p,share:p.share||(shares[i]!==undefined?rupees(String(shares[i])):'')})));setSplit(next);};
 const chooseKind=(next:string)=>{setKind(next);setError('');if(next==='carrier_rate')setPicks(list=>list.slice(0,1));};
 const bump=(rupee:number)=>setAmount(a=>rupees(String((rupeesToPaise(a)??0)+rupee*100)));

 const build=():ShipmentCostInput=>{
  const effective=isExpense?applied?.occurred_at:retain&&original?original.effective_at:kolkataInputToInstant(at);
  if(isExpense&&!applied)throw new Error('Choose the expense this cost comes from.');
  if(isRate&&!rate)throw new Error('Choose the rate card.');
  if(isManual&&(total===null||total===undefined))throw new Error('Enter the amount you paid.');
  if(!n)throw new Error('Pick at least one booking.');
  if(isRate&&n!==1)throw new Error('Pick one booking to estimate.');
  if(!effective)throw new Error('Enter the date you paid.');
  const reason=(note.trim()||(needsNote?'':autoReason)).slice(0,256);
  if(reason.length<3)throw new Error(isNA?'Say in a few words why there is no charge.':'Say in a few words what changed.');
  const value=isRate?0:total;
  if(value===null||value===undefined||!Number.isSafeInteger(value))throw new Error('Check the amount.');
  if(!isNA&&!isRate&&!zeroApplied&&value<=0)throw new Error('A cost must be more than zero. Choose “No charge for this” under More details instead.');
  const rows=isRate?[{booking_id:picks[0]!.id,parcel_id:null,amount_paise:0}]:picks.map((p,i)=>{
   const share=isNA||zeroApplied&&split==='even'?0:split==='even'?shares[i]!:rupeesToPaise(p.share);
   if(share===null||share===undefined||!isNA&&(zeroApplied?share!==0:share<=0))throw new Error(zeroApplied?'This expense was corrected to zero, so enter 0 as each share.':split==='even'?'The amount is too small to split across these bookings.':'Give each booking a share above zero.');
   return {booking_id:p.id,parcel_id:p.parcel||null,amount_paise:share};});
  if(rows.length>100||new Set(rows.map(a=>a.booking_id+':'+a.parcel_id)).size!==rows.length)throw new Error('Each booking or parcel can appear only once.');
  if(rows.reduce((sum,a)=>sum+BigInt(a.amount_paise),0n)>BigInt(value))throw new Error('The shares add up to more than the cost. Lower a share.');
  return {source_id:original?.source_id??null,expected_version:original?.version??0,category:isRate?'courier':category,state:isRate?'estimated':isExpense?'actual':isNA?'not_applicable':estimate?'estimated':'actual',amount_paise:value,effective_at:effective,reason,reference:(reference.trim()||autoReference).slice(0,128),
   supplier:isManual?(paidTo||(billNumber?'Not given':'No bill')).slice(0,128):null,document:isManual?(billNumber||noBill):null,line:isManual?(line.trim()||'1'):null,expense_id:isExpense?expense:null,rate_import_id:isRate?rate:null,rate_booking_id:isRate?picks[0]!.id:null,allocations:rows};
 };
 const submit=(batch=false)=>{try{const body=build();setError('');if(batch)queue(body);else save(body,isRate);}catch(e){setError(e instanceof Error?e.message:'Check the cost and its bookings.');}};

 const dateField=!isExpense&&(original?<><label className="cost-check"><input type="checkbox" checked={retain} onChange={e=>setRetain(e.target.checked)}/>Keep the original date ({formatKolkata(original.effective_at)})</label>{!retain&&<TextField label="Date paid" type="datetime-local" value={at} onChange={setAt} required/>}</>:<TextField label="Date paid" type="datetime-local" value={at} onChange={setAt} required/>);
 const term=results.term,found=results.data?.bookings??[],totalText=total!==null&&total!==undefined?formatMoney(String(total)):isRate?'From rate card':'₹0.00';
 return <section className="cost-editor quick" aria-labelledby="cost-entry-title">
  <header className="cost-editor-head"><span className="cost-editor-badge"><Msym name={original?'edit':'add'}/></span><div><h2 id="cost-entry-title" ref={headingRef} tabIndex={-1}>{original?'Change this cost':'Add a cost'}</h2><p>{original?'Your earlier version stays in the history.':'Only the amount and the bookings are needed. Everything else is optional.'}</p></div></header>
  <form className="cost-editor-form" noValidate onSubmit={e=>{e.preventDefault();submit();}}>
   <fieldset className="cost-quick" disabled={locked}><legend className="workspace-visually-hidden">The cost</legend>
    <div className="cost-amount-card">
     {isManual&&<><label className="cost-amount-label" htmlFor={amountId}>Amount (₹)</label>
      <div className="cost-amount-box"><span aria-hidden="true">₹</span><input ref={amountRef} id={amountId} inputMode="decimal" autoComplete="off" placeholder="0" value={amount} onChange={e=>setAmount(e.target.value)}/></div>
      <div className="cost-quick-add" role="group" aria-label="Quick add">{quickAdd.map(r=><button key={r} type="button" aria-label={`Add ₹${r}`} onClick={()=>bump(r)}>+₹{r}</button>)}</div></>}
     {isExpense&&<><SelectField aria-label="Expense" label="Expense" value={expense} onChange={setExpense} options={[{value:'',label:'Choose an expense'},...selectors.expenses.map(e=>({value:e.id,label:`${e.category} · ${formatMoney(e.amount_paise)} · ${formatKolkata(e.occurred_at,{day:'numeric',month:'short'})}${e.agent_basis?' · '+e.agent_basis:''}`}))]} required/>
      {applied?<p className="cost-hint"><Msym name="info"/>{formatMoney(applied.amount_paise)}, paid {formatKolkata(applied.occurred_at)}. This only links the expense to parcels; it does not pay it again.</p>:<p className="cost-hint"><Msym name="info"/>The amount comes from the expense you pick.</p>}
      {zeroApplied&&<p className="cost-hint"><Msym name="info"/>This expense was corrected to zero, so each share is ₹0.</p>}</>}
     {isRate&&<><SelectField aria-label="Rate card" label="Rate card" value={rate} onChange={setRate} options={[{value:'',label:'Choose a rate card'},...selectors.rates.map(r=>({value:r.id,label:`Rates from ${formatKolkata(r.effective_from,{day:'numeric',month:'short'})} to ${formatKolkata(r.effective_to,{day:'numeric',month:'short',year:'numeric'})} · ${short(r.id)}`}))]} required/>
      <p className="cost-hint"><Msym name="info"/>Pick one booking below. We work out the courier cost from its service, place and weight, and show it before anything is saved.</p></>}
     {isNA&&<p className="cost-hint"><Msym name="info"/>No {cat.toLowerCase()} charge for the bookings you pick. A real cost added later still wins.</p>}
    </div>

    <fieldset className="cost-section" disabled={locked||!!original||isRate}><legend>What is it for?</legend>
     <div className="cost-pills">{costCategories.map(c=><label key={c.value} className="cost-pill-choice" title={c.hint}><span className="cost-choice-radio"><input type="radio" name="cost-category" aria-label={c.label} value={c.value} checked={(isRate?'courier':category)===c.value} onChange={()=>setCategory(c.value)}/></span><Msym name={c.icon}/>{c.label}</label>)}</div>
    </fieldset>

    <section className="cost-section cost-picker" aria-labelledby={pickTitle}>
     <div className="cost-section-head"><h3 id={pickTitle}>{isRate?'Which booking?':'Which bookings?'}</h3>
      <div className="cost-seg" role="group" aria-label="How to find bookings"><button type="button" aria-pressed={mode==='search'} onClick={()=>setMode('search')}><Msym name="search"/>Search</button><button type="button" aria-pressed={mode==='lots'} onClick={()=>setMode('lots')}><Msym name="inventory_2"/>Pick a lot</button></div></div>
     {mode==='search'?<>
      <div className="cost-search"><Msym name="search"/><input type="search" aria-label="Search customer name or docket number" placeholder="Customer name or docket number" value={query} onChange={e=>setQuery(e.target.value)} autoComplete="off" spellCheck={false}/></div>
      <div className="cost-results-label">{term?'Matching bookings':'Recent bookings'}{results.phase==='loading'&&<span className="cost-muted"> · looking…</span>}</div>
      {results.phase==='error'&&<p className="cost-hint"><Msym name="warning"/>Bookings did not load. <button type="button" className="btn btn-text" onClick={()=>setAttempt(a=>a+1)}>Try again</button></p>}
      {results.phase==='ready'&&!found.length&&<p className="cost-empty-line">{term?`No bookings match “${term}”.`:'No bookings yet.'}</p>}
      {term&&!!results.data?.lots.length&&<div className="cost-lot-chips">{results.data.lots.map(l=><button key={l.id} type="button" className="cost-lot-chip" disabled={!!lotBusy} onClick={()=>void addLot(l)}><Msym name="inventory_2"/>Add lot {l.name} · {l.bookings}</button>)}</div>}
      {!!found.length&&<ul className="cost-results">{found.map(b=>{const on=picked(b.id),p=pickFrom(b);return <li key={b.id}><label className={on?'cost-result on':'cost-result'}><span className="cost-result-box"><input type="checkbox" checked={on} onChange={()=>toggle(b)} aria-label={`${p.title} · ${p.detail}`}/></span><span className="cost-avatar" aria-hidden="true">{initials(p.title)}</span><span className="cost-result-main"><strong>{p.title}</strong><small>{p.detail}</small></span>{on&&<Msym name="check_circle"/>}</label></li>;})}</ul>}
     </>:<>
      {lots===null&&<p className="cost-muted">Looking for lots…</p>}
      {lots&&!lots.length&&<p className="cost-empty-line">No open lots yet. Lots you make on the Lots page show up here.</p>}
      {!!lots?.length&&<div className="cost-lots">{lots.map(l=><button key={l.id} type="button" className="cost-lot" disabled={!!lotBusy||!l.bookings} onClick={()=>void addLot(l)}><span className="cost-lot-icon"><Msym name="inventory_2"/></span><span className="cost-lot-main"><strong>{l.name}</strong><small>{l.bookings} {l.bookings===1?'booking':'bookings'} · {l.code}</small></span><span className="cost-lot-add">{lotBusy===l.id?'Adding…':isRate?'Add one':'Add all'}</span></button>)}</div>}
     </>}
     <div className="cost-picked" aria-live="polite">
      <div className="cost-picked-head"><strong>{n} {n===1?'booking':'bookings'} picked</strong>
       {!!n&&!isRate&&!isNA&&<div className="cost-seg small" role="group" aria-label="How to split the amount"><button type="button" aria-pressed={split==='even'} onClick={()=>chooseSplit('even')}>Split evenly</button><button type="button" aria-pressed={split==='custom'} onClick={()=>chooseSplit('custom')}>Set each share</button></div>}
       {n>1&&<button type="button" className="btn btn-text cost-clear" onClick={()=>setPicks([])}>Clear all</button>}</div>
      {!n&&<p className="cost-muted">Tick bookings above, or pick a lot to add all its bookings at once.</p>}
      {split==='custom'&&!!n&&!isRate&&!isNA&&total!==null&&total!==undefined&&<p className={left===0n?'cost-split-note good':'cost-split-note warn'}>{left===0n?<><Msym name="check"/>All {formatMoney(String(total))} assigned</>:left>0n?`${formatMoney(left.toString())} not assigned yet`:`${formatMoney((-left).toString())} too much`}</p>}
      {!!n&&<ol className="cost-picked-list">{picks.map((p,i)=><li key={p.id}><span className="cost-avatar" aria-hidden="true">{initials(p.title)}</span><span className="cost-picked-main"><strong>{p.title}</strong><small>{p.detail}</small></span>
       {(p.parcels.length>1||!!p.parcel)&&<select className="cost-parcel" aria-label={`Parcel ${i+1}`} value={p.parcel} onChange={e=>setPick(i,{parcel:e.target.value})}><option value="">All parcels</option>{p.parcels.map((x,k)=><option key={x.id} value={x.id}>{x.docket||`Parcel ${k+1}`}</option>)}</select>}
       {!isRate&&!isNA&&(split==='custom'?<span className="cost-share-box"><span aria-hidden="true">₹</span><input aria-label={`Share ${i+1} (₹)`} inputMode="decimal" value={p.share} onChange={e=>setPick(i,{share:e.target.value})}/></span>:<span className="cost-share t-figure">{shares[i]!==undefined?formatMoney(String(shares[i])):'—'}</span>)}
       <button type="button" className="cost-remove" aria-label={`Remove booking ${i+1}`} onClick={()=>setPicks(list=>list.filter((_,k)=>k!==i))}><Msym name="close"/></button></li>)}</ol>}
     </div>
    </section>

    <div className="cost-section cost-note-field">
     <label htmlFor={noteId}>{needsNote?(isNA?'Why is there no charge?':'What changed?'):'Note (optional)'}</label>
     <textarea id={noteId} rows={3} maxLength={256} value={note} onChange={e=>setNote(e.target.value)} placeholder={needsNote?'A few words are enough':'Anything to explain? For example: extra charge for a fragile box'}/>
     <span className="cost-counter" aria-hidden="true">{note.length}/256</span>
    </div>

    <details className="cost-more" open={!!original&&original.evidence.kind!=='manual'}><summary>More details <small>optional</small></summary>
     <fieldset className="cost-section" disabled={locked||!!original}><legend>Where is the amount from?</legend>
      <div className="cost-pills">{sources.map(s=><label key={s.value} className="cost-pill-choice"><span className="cost-choice-radio"><input type="radio" name="cost-source" aria-label={s.label} value={s.value} checked={kind===s.value} onChange={()=>chooseKind(s.value)}/></span><Msym name={s.icon}/>{s.label}</label>)}</div>
     </fieldset>
     <div className="cost-fields">
      {isManual&&<><TextField label="Paid to" maxLength={128} value={supplier} onChange={setSupplier} placeholder="Courier or shop name"/><TextField label="Bill number" maxLength={128} spellCheck={false} value={document} onChange={setDocument} placeholder="Leave empty if there is no bill"/><TextField label="Bill line" maxLength={128} spellCheck={false} value={line} onChange={setLine} placeholder="1" helper="Use a different line when one bill has several costs."/></>}
      {dateField}
      <TextField label="Your reference" maxLength={128} value={reference} onChange={setReference} placeholder={autoReference}/>
      {isManual&&<label className="cost-check"><input type="checkbox" checked={estimate} onChange={e=>setEstimate(e.target.checked)}/>This is only an estimate. I’ll add the real bill later.</label>}
     </div>
    </details>
   </fieldset>
   {error&&<p className="cost-error" role="alert"><Msym name="error"/>{error}</p>}
   <div className="cost-actions cost-footer">
    <div className="cost-total"><span>Total</span><strong className="t-figure">{totalText}</strong><small>{n?`on ${n} ${n===1?'booking':'bookings'}`:'No bookings picked yet'}</small></div>
    <span className="cost-actions-gap"/>
    <button type="button" className="btn btn-text" disabled={locked} onClick={cancel}>Cancel</button>
    {!original&&<button type="button" className="btn btn-outlined" disabled={locked} onClick={()=>submit(true)}>Add to the list instead</button>}
    <button className="btn btn-filled" disabled={locked}><Msym name={isRate?'bolt':'check'}/>{isRate?'Work out the estimate':original?'Save changes':'Save cost'}</button>
   </div>
  </form>
 </section>;
}

import React,{useMemo,useRef,useState} from 'react';
import {useLocation,useNavigate,useSearchParams} from 'react-router-dom';
import {canAdminister,type OperatorRole,type PerformanceRow,type SalesAmounts} from '@shippingco/shared';
import type {ScopeController} from '../operator/scope';
import {scopedApi} from '../data-access/scoped-api';
import {reportWorkspace,type WorkspaceSale} from '../data-access/report-workspace';
import {parcels,type ParcelRead} from '../data-access/parcels';
import {allLotPages} from './LotsWorkspace';
import {useResource} from './hooks';
import {DataRefresh,Loading,Failure} from './AsyncState';
import {businessDay,dayStart,shiftDay} from './business-dates';
import {formatKolkata} from './format';
import {ReportTile} from './ReportTile';
import {FilterChips,IconTile} from '../components/m3/Controls';
import {Card,EmptyState} from '../components/m3/Surface';
import {Button} from '../components/m3/Button';
import {Msym} from '../components/m3/Icon';
import DataTable,{type Column} from '../components/m3/DataTable';
import {PageHeader} from '../components/workspace/Workspace';
import {reportGroups,reportTools,canOpenTool,ReportTool,type ReportGroup} from './report-tools';
import './report-workspace.css';
export const reportCatalog:{id:string;icon:string;title:string;desc:string;group:ReportGroup}[]=[{id:'sales',icon:'list_alt',title:'Sales register',desc:'Every assessed booking with its charges and tax',group:'money'},{id:'gst',icon:'receipt_long',title:'GST summary',desc:'Taxable value and GST, grouped by rate',group:'money'},{id:'due',icon:'currency_rupee',title:'Outstanding',desc:'Booking balances still to be collected',group:'money'},{id:'city',icon:'pin_drop',title:'Destinations',desc:'Where your parcels and billed amounts go',group:'shop'},{id:'delivery',icon:'check_circle',title:'Delivery performance',desc:'Recorded deliveries, delays and failed attempts',group:'shop'}];
const periods=[{value:'month',label:'This month'},{value:'lastmonth',label:'Last month'},{value:'quarter',label:'This quarter'},{value:'fy',label:'Financial year'}];
export function reportWindow(period:string,now=new Date()){
 const today=businessDay(now),y=Number(today.slice(0,4)),m=Number(today.slice(5,7)),first=(year:number,month:number)=>`${year}-${String(month).padStart(2,'0')}-01`;
 const fy=m>=4?y:y-1,q=Math.floor(((m-4+12)%12)/3)+1;
 const from=period==='fy'?first(fy,4):period==='quarter'?first(y,Math.floor((m-1)/3)*3+1):period==='lastmonth'?first(m===1?y-1:y,m===1?12:m-1):first(y,m);
 const to=period==='lastmonth'?shiftDay(first(y,m),-1):today;
 return {from,to,label:period==='fy'?`FY ${fy}–${String(fy+1).slice(2)}`:period==='quarter'?`Q${q} · FY ${fy}–${String(fy+1).slice(2)}`:formatKolkata(dayStart(from),{month:'long',year:'numeric'})};
}
export function reportMoney(value:string|bigint){const n=BigInt(value),abs=n<0n?-n:n,fraction=abs%100n;return (n<0n?'-':'')+'₹'+new Intl.NumberFormat('en-IN').format(abs/100n)+(fraction?'.'+String(fraction).padStart(2,'0'):'');}
const decimal=(value:string|bigint)=>{const n=BigInt(value),abs=n<0n?-n:n;return (n<0n?'-':'')+String(abs/100n)+'.'+String(abs%100n).padStart(2,'0');};
export function reportCsv(headers:string[],rows:unknown[][]){const escape=(v:unknown)=>{const s=String(v??'');return '"'+(/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/.test(s)?"'"+s:s).replaceAll('"','""')+'"';};return '\uFEFF'+[headers,...rows].map(row=>row.map(escape).join(',')).join('\r\n')+'\r\n';}
const statuses:Record<string,string>={booked:'Booked',checked_in:'Checked in',dispatched:'Dispatched',in_transit:'In transit',out_for_delivery:'Out for delivery',failed_attempt:'Failed attempt',held_at_office:'Held at office',delivered:'Delivered',rto:'Return to origin',cancelled:'Cancelled'};
const total=(rows:WorkspaceSale[],key:keyof SalesAmounts)=>rows.reduce((n,r)=>n+BigInt(r.amounts[key]),0n);
export function paymentLabel(row:WorkspaceSale){return BigInt(row.amounts.outstanding)>0n?BigInt(row.amounts.collections)-BigInt(row.amounts.refunds)>0n?'Part paid':'To pay':BigInt(row.amounts.refundable_credit)>0n?'Credit balance':BigInt(row.amounts.gross)>0n?'Paid':'No amount due';}
const delay=(r:PerformanceRow)=>r.outcome==='delayed'||r.status!=='delivered'&&r.status!=='rto'&&r.original_eta_at!==null&&r.revised_eta_at!==null&&Date.parse(r.revised_eta_at)>Date.parse(r.original_eta_at);
interface Sale extends WorkspaceSale{docket:string;customer:string;phone:string;destination:string;service:string;parcelCount:number;age:number}
interface TableRow{id:string;[key:string]:string|number|null}
interface Bar{label:string;value:bigint;tone?:string}
export function ReportWorkspace({controller,roles}:{controller:ScopeController;roles:readonly OperatorRole[]}){
 const api=useMemo(()=>scopedApi(controller),[controller]),source=useMemo(()=>reportWorkspace(api),[api]),nav=useNavigate(),location=useLocation(),[params,setParams]=useSearchParams();
 const selected=location.pathname.split('/')[3],meta=reportCatalog.find(r=>r.id===selected),period=['month','lastmonth','quarter','fy'].includes(params.get('period')??'')?params.get('period')!:'month',win=reportWindow(period);
 const tool=reportTools.find(t=>t.id===selected),[toolBusy,setToolBusy]=useState(false);
 const canFinance=roles.some(r=>['org_admin','franchise_admin','accountant'].includes(r)),canDelivery=roles.some(r=>['org_admin','franchise_admin','operator','dispatcher','read_only','delivery_agent'].includes(r)),hasParties=roles.some(r=>['org_admin','franchise_admin','operator','dispatcher','read_only'].includes(r));
 const canExport=meta?.id==='delivery'?canAdminister(roles,'operations.export'):canAdminister(roles,'financial.export')||roles.includes('accountant');
 // A moved report brings its own data; the period figures are only for the grid and the five live reports.
 const data=useResource(api.franchise+'report-workspace:'+(tool?'tool':win.from+':'+win.to),async(signal:AbortSignal)=>{if(tool)return {finance:null,delivery:null,items:[]};const [finance,delivery,items]=await Promise.all([canFinance?source.finance(win.from,win.to,signal):Promise.resolve(null),canDelivery?source.delivery(win.from,win.to,signal):Promise.resolve(null),hasParties?allLotPages(cursor=>parcels(api).list({limit:100,cursor},signal)):Promise.resolve([])]);return {finance,delivery,items};});
 const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false),view=useRef<TableRow[]>([]),captured=data.value;
 const metadata=new Map<string,ParcelRead[]>();for(const p of captured?.items??[]){const entries=metadata.get(p.booking_id)??[];entries.push(p);metadata.set(p.booking_id,entries);}
 const deliveries=captured?.delivery?.rows??[],byBooking=new Map(deliveries.map(r=>[r.booking_id,r]));
 const sales:Sale[]=(captured?.finance?.rows??[]).map(r=>{const parcels=metadata.get(r.id)??[],p=parcels[0],performance=byBooking.get(r.id);return {...r,docket:parcels.map(p=>p.docket).join(', ')||r.id,customer:p?.sender.name??'Not recorded',phone:p?.sender.phone??'',destination:[...new Set(parcels.map(p=>p.details?.city||p.destination_key).filter(Boolean))].join(', ')||performance?.destination||'Not recorded',service:performance?.service??'Not recorded',parcelCount:parcels.length,age:Math.max(0,Math.round((Date.parse(businessDay(new Date(captured!.finance!.as_of)))-Date.parse(businessDay(new Date(r.confirmed_at))))/86400000))};});
 const outstanding=sales.filter(r=>BigInt(r.amounts.outstanding)>0n),cities=new Set(sales.filter(r=>r.destination!=='Not recorded').map(r=>r.destination)),attention=deliveries.filter(r=>r.status==='failed_attempt'||r.status==='rto'||delay(r)).length;
 const headlines:Record<string,{metric:string;detail:string}>={sales:{metric:captured?.finance?reportMoney(total(sales,'gross')):'—',detail:`${sales.length} booking${sales.length===1?'':'s'}`},gst:{metric:captured?.finance?reportMoney(total(sales,'gst')):'—',detail:'GST on assessed sales'},due:{metric:captured?.finance?reportMoney(total(outstanding,'outstanding')):'—',detail:`${outstanding.length} to collect`},city:{metric:captured?String(cities.size):'—',detail:`cit${cities.size===1?'y':'ies'} served`},delivery:{metric:captured?.delivery?String(attention):'—',detail:attention?'need attention':deliveries.length?'no recorded exceptions':'no parcels in this period'}};
 let rows:TableRow[]=[],columns:Column<TableRow>[]=[],bars:Bar[]=[];
 const text=(key:string,label:string,type:'text'|'enum'|'date'|'num'='text'):Column<TableRow>=>({key,label,type,render:r=>key==='docket'?<span className="mono">{r[key]}</span>:key==='date'?formatKolkata(String(r[key]),{day:'numeric',month:'numeric',year:'numeric'}):key==='booked'?formatKolkata(String(r[key])):String(r[key]??'Not recorded')});
 const money=(key:string,label:string):Column<TableRow>=>({key,label,type:'money',accessor:r=>Number(r[key])/100,render:r=>reportMoney(String(r[key])),total:true,aggregate:visible=>reportMoney(visible.reduce((n,r)=>n+BigInt(String(r[key])),0n))});
 const number=(key:string,label:string):Column<TableRow>=>({...text(key,label,'num'),total:true});
 // Outstanding, one line per customer: who to call first, from the same booking rows.
 const debtors:TableRow[]=[];
 if(meta?.id==='due'){const groups=new Map<string,Sale[]>();for(const r of outstanding){const key=r.customer+'\u0000'+r.phone;groups.set(key,[...(groups.get(key)??[]),r]);}
  for(const [key,items] of groups)debtors.push({id:key,customer:items[0]!.customer,phone:items[0]!.phone||'Not recorded',count:items.length,oldest:Math.max(...items.map(r=>r.age)),amount:String(total(items,'outstanding'))});
  debtors.sort((a,b)=>BigInt(String(b.amount))>BigInt(String(a.amount))?1:BigInt(String(b.amount))<BigInt(String(a.amount))?-1:0);}
 const debtorColumns:Column<TableRow>[]=[text('customer','Customer'),text('phone','Phone'),number('count','Bookings'),text('oldest','Oldest (days)','num'),money('amount','Amount')];
 if(meta?.id==='sales'){
  rows=sales.map(r=>({id:r.id,docket:r.docket,date:r.confirmed_at,customer:r.customer,destination:r.destination,service:r.service,taxable:r.amounts.taxable,cgst:r.amounts.cgst,sgst:r.amounts.sgst,igst:r.amounts.igst,total:r.amounts.gross,payment:paymentLabel(r)}));
  columns=[text('docket','Docket'),text('date','Date','date'),text('customer','Customer'),text('destination','Destination','enum'),text('service','Service','enum'),money('taxable','Taxable'),money('cgst','CGST'),money('sgst','SGST'),money('igst','IGST'),money('total','Total'),{key:'payment',label:'Payment',type:'enum',render:r=><span className={`pill ${r.payment==='Paid'?'st-delivered':r.payment==='To pay'||r.payment==='Part paid'?'pill-warn':'st-booked'}`}>{r.payment}</span>}];
  const days=new Map<string,bigint>();for(const r of sales){const day=businessDay(new Date(r.confirmed_at));days.set(day,(days.get(day)??0n)+BigInt(r.amounts.gross));}bars=[...days].sort(([a],[b])=>a.localeCompare(b)).slice(-14).map(([label,value])=>({label,value}));
 }else if(meta?.id==='gst'){
  const groups=new Map<string,Sale[]>();for(const r of sales)groups.set(r.rate,[...(groups.get(r.rate)??[]),r]);
  rows=[...groups].map(([rate,items])=>{const [n,d]=rate.split('/').map(Number),label=(n!/d!*100).toLocaleString('en-IN',{maximumFractionDigits:4})+'%';return {id:rate,rate:label,count:items.length,taxable:String(total(items,'taxable')),cgst:String(total(items,'cgst')),sgst:String(total(items,'sgst')),igst:String(total(items,'igst')),gst:String(total(items,'gst'))};});
  columns=[text('rate','Rate'),number('count','Bookings'),money('taxable','Taxable value'),money('cgst','CGST'),money('sgst','SGST'),money('igst','IGST'),money('gst','Total GST')];bars=rows.map(r=>({label:String(r.rate)+' rate',value:BigInt(String(r.gst))}));
 }else if(meta?.id==='due'){
  rows=outstanding.map(r=>({id:r.id,docket:r.docket,customer:r.customer,phone:r.phone||'Not recorded',destination:r.destination,age:r.age,amount:r.amounts.outstanding}));columns=[text('docket','Docket'),text('customer','Customer'),text('phone','Phone'),text('destination','Destination','enum'),text('age','Days old','num'),money('amount','Amount'),{key:'call',label:'Contact',accessor:()=>'',render:r=>typeof r.phone==='string'&&/^\+[1-9][0-9]{7,14}$/.test(r.phone)?<a className="btn btn-text btn-sm" href={'tel:'+r.phone}><Msym name="call"/>Call</a>:'Not recorded'}];
  bars=[{label:'0–3 days',value:0n,tone:'good'},{label:'4–7 days',value:0n,tone:'warning'},{label:'Over a week',value:0n,tone:'critical'}];for(const r of outstanding)bars[r.age<=3?0:r.age<=7?1:2]!.value+=BigInt(r.amounts.outstanding);
 }else if(meta?.id==='city'){
  const groups=new Map<string,Sale[]>();for(const r of sales)groups.set(r.destination,[...(groups.get(r.destination)??[]),r]);rows=[...groups].map(([city,items])=>({id:city,city,count:items.reduce((n,r)=>n+r.parcelCount,0),billed:String(total(items,'gross'))}));columns=[text('city','City'),number('count','Parcels'),money('billed','Billed')];bars=rows.map(r=>({label:String(r.city),value:BigInt(String(r.billed))})).sort((a,b)=>a.value===b.value?0:a.value>b.value?-1:1).slice(0,8);
 }else if(meta?.id==='delivery'){
  rows=deliveries.map(r=>{const p=captured?.items.find(p=>p.id===r.id);return {id:r.id,docket:p?.docket??r.id,customer:p?.sender.name??'Not recorded',destination:p?.details?.city||r.destination||'Not recorded',status:statuses[r.status]??r.status,attempts:r.failed_attempts,delay:delay(r)?'Yes':r.route_id?'No':'Not recorded',booked:r.confirmed_at};});
  columns=[text('docket','Docket'),text('customer','Customer'),text('destination','Destination','enum'),{key:'status',label:'Status',type:'enum',render:r=><span className={`pill ${r.status==='Delivered'?'st-delivered':['Failed attempt','Return to origin'].includes(String(r.status))?'pill-err':'st-booked'}`}>{r.status}</span>},text('attempts','Failed attempts','num'),{...text('delay','Delayed','enum'),render:r=>r.delay==='Yes'?<span className="pill pill-err">Yes</span>:String(r.delay)},text('booked','Booked','date')];
  const counts=new Map<string,number>();for(const r of deliveries)counts.set(r.status,(counts.get(r.status)??0)+1);bars=[...counts].map(([st,n])=>({label:statuses[st]??st,value:BigInt(n),tone:st==='delivered'?'good':['failed_attempt','rto'].includes(st)?'critical':undefined}));
 }
 async function download(){if(!meta||!captured||busy||!canExport)return;setBusy(true);setNotice('');try{const evidence=meta.id==='delivery'?captured.delivery:captured.finance;if(!evidence)return;const result=await source.execute(source.authorize(meta.id==='delivery'?'delivery':'finance',evidence.export_token));if(result.id!==evidence.id)throw Error('Report identity changed');const selected=view.current,visibleColumns=columns.filter(c=>c.key!=='call'),values=selected.map(row=>visibleColumns.map(c=>{const value=row[c.key];return c.type==='money'?decimal(String(value)):value;}));const csv=reportCsv(['Report','Period','Captured at',...visibleColumns.map(c=>String(c.label))],values.map(row=>[meta.title,win.label,evidence.as_of,...row]));const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=`${meta.id}-${win.from}-${win.to}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice(`Exported ${selected.length} row${selected.length===1?'':'s'} from the current filtered view.`);}catch{setNotice('Export could not be authorized. Refresh the report and check your access before trying again.');}finally{setBusy(false);}}
 const allowed=meta?.id==='delivery'?canDelivery:canFinance;
 const back=<button className="backlink" disabled={toolBusy} onClick={()=>nav('/business/reports?period='+period)}><Msym name="arrow_back"/>All reports</button>;
 if(tool)return <div className="page live-reports report-tool">
  {back}<div className="rep-head"><IconTile name={tool.icon} size="lg"/><div className="u-grow"><h1 className="rep-title">{tool.title}</h1><p className="rep-desc">{tool.desc}</p></div></div>
  <ReportTool id={tool.id} controller={controller} roles={roles} busy={setToolBusy}/>
 </div>;
 // Every report a role may open, grouped by who asks for it. An empty group is not drawn.
 const figures=reportCatalog.filter(r=>r.id==='delivery'?canDelivery:canFinance),tools=reportTools.filter(t=>canOpenTool(t.id,roles));
 return <div className="page live-reports">
  {/* The index carries the page title; a report that has been opened carries its own. */}
  {!meta&&<PageHeader title="Reports"/>}
  {meta&&<>{back}<div className="rep-head"><IconTile name={meta.icon} size="lg"/><div className="u-grow"><h1 className="rep-title">{meta.title}</h1><p className="rep-desc">{meta.desc} · {win.label}</p></div><Button icon="download" variant="outlined" onClick={()=>{void download();}} disabled={!canExport||busy||!rows.length||data.phase!=='ready'}>Export</Button></div></>}
 <div className="report-period"><FilterChips options={periods} value={period} onChange={v=>{setNotice('');setParams({period:v});}}/><DataRefresh resource={data} disabled={busy}/></div>{notice&&<p role="status">{notice}</p>}
 {!meta?<>{data.phase==='error'&&<Failure label="Report figures could not be loaded." retry={data.reload}/>}{reportGroups.map(group=>{
   const cards=figures.filter(r=>r.group===group.id),rowsInGroup=tools.filter(t=>t.group===group.id);
   if(!cards.length&&!rowsInGroup.length)return null;
   return <section key={group.id} className="report-group" aria-labelledby={'report-group-'+group.id}>
    <h2 id={'report-group-'+group.id} className="report-group-title">{group.label}</h2>
    {/* One card, one grid: figure reports show this period's figure, the rest say what they give you. */}
    <div className="report-tiles">
     {cards.map(r=><ReportTile key={r.id} icon={r.icon} title={r.title} description={r.desc} metric={headlines[r.id]!.metric} detail={data.phase==='loading'?'Loading…':data.phase==='error'?'Figures unavailable':headlines[r.id]!.detail} onClick={()=>nav('/business/reports/'+r.id+'?period='+period)}/>)}
     {rowsInGroup.map(t=><ReportTile key={t.id} icon={t.icon} title={t.title} description={t.desc} tag={t.tag} onClick={()=>nav('/business/reports/'+t.id+'?period='+period)}/>)}
    </div>
   </section>;
  })}</>:!allowed?<p role="alert">This report is unavailable for your role.</p>:data.phase==='loading'&&!data.value?<Loading label="Loading report figures…"/>:data.phase==='error'?<Failure label="Report figures could not be loaded." retry={data.reload}/>:!rows.length?<Card><EmptyState icon="query_stats" title={`Nothing in ${win.label}`} sub="No assessed records match this report. Try another period."/></Card>:<><Card pad className="rep-chart">{meta.id==='sales'?<DailyChart bars={bars}/>:<ReportBars bars={bars} money={meta.id!=='delivery'}/>}</Card><Card><DataTable key={meta.id+period} caption={meta.title} rows={rows} columns={columns} viewRef={view}/>{meta.id==='gst'&&<p className="rep-note"><Msym name="info"/><span>Tax figures come from each assessed booking and its recorded financial corrections. This report does not calculate or change GST.</span></p>}</Card>{meta.id==='due'&&debtors.length>0&&<Card className="rep-debtors"><DataTable key={'debtors'+period} caption="Outstanding by customer" rows={debtors} columns={debtorColumns}/></Card>}</>}
 {(()=>{const evidence=captured&&(meta?.id==='delivery'?captured.delivery:captured.finance??captured.delivery);return evidence&&<p className="rep-note">Captured {formatKolkata(evidence.as_of)} · Asia/Kolkata. Refresh to include newer records.</p>;})()}
 </div>;
}
function ReportBars({bars,money}:{bars:Bar[];money:boolean}){const peak=bars.reduce((n,b)=>b.value>n?b.value:n,1n);return <ul className="rows report-bars">{bars.map(b=><li key={b.label}><span className="rows-lbl" title={b.label}>{b.label}</span><span className="rows-track"><span className={`rows-fill${b.tone?' tone-'+b.tone:''}`} style={{width:`${Number((b.value>0n?b.value:0n)*10000n/peak)/100}%`}}/></span><span className="rows-val">{money?reportMoney(b.value):String(b.value)}</span></li>)}</ul>;}
function DailyChart({bars}:{bars:Bar[]}){const peak=bars.reduce((n,b)=>b.value>n?b.value:n,1n);return <div className="cols report-daily" role="img" aria-label="Billed amounts by booking date">{bars.map(b=><span key={b.label} className="cols-col" title={`${b.label}: ${reportMoney(b.value)}`}><span className="cols-bar is-today" style={{height:`${Number((b.value>0n?b.value:0n)*10000n/peak)/100}%`}}/><span className="cols-lbl">{formatKolkata(dayStart(b.label),{day:'numeric',month:'short'})}</span></span>)}</div>;}

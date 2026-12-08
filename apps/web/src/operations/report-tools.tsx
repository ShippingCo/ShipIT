import React,{useMemo} from 'react';
import {canAdminister,type OperatorRole} from '@shippingco/shared';
import type {ScopeController} from '../operator/scope';
import {scopedApi} from '../data-access/scoped-api';
import {settings} from '../data-access/settings';
import {accountant} from '../data-access/accountant';
import {shipmentCosts} from '../data-access/shipment-cost';
import {effectiveness} from '../data-access/effectiveness';
import {useResource,usePagedResource} from './hooks';
import {EffectivenessView} from './Effectiveness';
import {ShipmentCosts} from './ShipmentCosts';
import {AccountantRegister} from './AccountantRegister';
import OwnerSummaries from './OwnerSummaries';
import './report-page.css';

/** Where a report sits on the Reports page. */
export type ReportGroup='money'|'shop'|'accountant';
export const reportGroups:{id:ReportGroup;label:string}[]=[
 {id:'money',label:'Money'},{id:'shop',label:'Running the shop'},{id:'accountant',label:'Your accountant and owners'},
];
export type ReportToolId='costs'|'messages'|'accountant'|'owner';

/**
 * Reports that keep their own dates, saved copies or schedules, so they carry no period
 * figure on their card. They used to sit behind "advanced reporting tools"; they now open
 * from the Reports page at /business/reports/<id> like every other report.
 */
export const reportTools:{id:ReportToolId;icon:string;title:string;desc:string;tag:string;group:ReportGroup}[]=[
 {id:'costs',icon:'calculate',title:'Parcel costs and profit',desc:'What each parcel cost you against what you charged',tag:'Margin per parcel',group:'money'},
 {id:'messages',icon:'forum',title:'Messages and the assistant',desc:'Customers reached, and questions answered without a person',tag:'Week by week',group:'shop'},
 {id:'accountant',icon:'account_balance',title:'Accountant register',desc:'Every financial record for a period, in the form a CA asks for',tag:'CSV for your CA',group:'accountant'},
 {id:'owner',icon:'description',title:'Owner summaries',desc:'Scheduled WhatsApp summaries for owners, and what was sent',tag:'On WhatsApp',group:'accountant'},
];

const financeRoles:OperatorRole[]=['org_admin','franchise_admin','accountant'];
/** The same gates the advanced page used: no report becomes visible to a role that could not open it before. */
export function canOpenTool(id:ReportToolId,roles:readonly OperatorRole[]):boolean{
 const exporter=canAdminister(roles,'financial.export');
 return id==='messages'?exporter||roles.some(r=>r==='org_admin'||r==='franchise_admin'):exporter||roles.some(r=>financeRoles.includes(r));
}

export function ReportTool({id,controller,roles,busy}:{id:ReportToolId;controller:ScopeController;roles:readonly OperatorRole[];busy:(locked:boolean)=>void}){
 const api=useMemo(()=>scopedApi(controller),[controller]);
 const generation=controller.runtime.ticket().generation;
 const finance=id!=='messages';
 const canExport=canAdminister(roles,'financial.export')||roles.some(r=>r==='franchise_admin'||r==='accountant');
 const settingsSource=useMemo(()=>settings(api),[api]);
 const accountantSource=useMemo(()=>accountant(api),[api]);
 const costSource=useMemo(()=>shipmentCosts(api),[api]);
 const effectivenessSource=useMemo(()=>effectiveness(api),[api]);
 const preference=useResource('report-preference-'+generation,signal=>finance?settingsSource.read('franchise',signal):Promise.resolve(null));
 const scopes=usePagedResource('authorized-report-scopes-'+generation,async(cursor,signal)=>{if(!finance)return {items:[],page:{has_more:false,next_cursor:null}};const p=await settingsSource.scopes(cursor??undefined,signal);return {items:p.items,page:{has_more:p.next_cursor!==null,next_cursor:p.next_cursor}};});
 const franchises=scopes.items;
 const scopeNotice=finance&&<>{scopes.phase==='error'&&<><p role="alert">Authorized report scopes could not be loaded.</p><button className="btn btn-outlined" onClick={scopes.reload}>Reload report scope options</button></>}{scopes.page.has_more&&<button className="btn btn-outlined" disabled={scopes.phase==='more'} onClick={scopes.loadMore}>Load more authorized franchises</button>}</>;
 if(!canOpenTool(id,roles))return <p role="alert">This report is unavailable for your role.</p>;
 const body=id==='messages'?<EffectivenessView source={effectivenessSource}/>
  :id==='accountant'?<AccountantRegister key={generation} source={accountantSource} canExport={canExport} franchises={franchises}/>
  :id==='owner'?<OwnerSummaries key={generation} controller={controller} canExport={canExport} franchises={franchises}/>
  :<ShipmentCosts key={generation} source={costSource} canManage={canAdminister(roles,'financial.export')} canExport={canExport} franchises={franchises} preference={preference.value?.values.report_scope??null} busy={busy} isCurrent={()=>controller.runtime.isCurrent(costSource.api.scope)}/>;
 // The moved reports' styles are written against the service frame they used to render in.
 return <div className="report-tool-body service-reports reference-service">{scopeNotice}{finance&&preference.phase==='error'&&<p role="status">Report scope preference could not be resolved. No saved preference was applied.</p>}{body}</div>;
}

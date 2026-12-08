import React from 'react';
import {Navigate,useLocation,useSearchParams} from 'react-router-dom';
import type {OperatorRole} from '@shippingco/shared';
import type {ScopeController} from '../operator/scope';
import {ReportWorkspace} from './ReportWorkspace';

/**
 * Saved-report links that predate the single Reports page, and the report that now holds
 * each one. Owner summaries sent over WhatsApp still carry `?owner_report=`, so this map is
 * how a message already in a phone keeps opening the right report.
 */
const moved:[param:string,report:string][]=[
 ['owner_report','owner'],['accountant_snapshot','accountant'],['contribution_snapshot','costs'],['effectiveness_snapshot','messages'],
];
/** Old links to reports that no longer exist on their own (any other saved snapshot, or the advanced view); they land on the Reports page. */
const retiredParam=(key:string)=>key==='view'||key==='snapshot'||key.endsWith('_snapshot')&&!moved.some(([param])=>param===key);

export default function Reports(props:{controller:ScopeController;roles:readonly OperatorRole[]}){
 const [params]=useSearchParams(),location=useLocation();
 if(location.pathname.replace(/\/$/,'')==='/business/reports'){
  const hit=moved.find(([param])=>params.has(param));
  if(hit)return <Navigate replace to={'/business/reports/'+hit[1]+'?'+new URLSearchParams([[hit[0],params.get(hit[0])!]]).toString()}/>;
  if([...params.keys()].some(retiredParam)){const kept=new URLSearchParams(params);for(const key of [...params.keys()].filter(retiredParam))kept.delete(key);const rest=kept.toString();return <Navigate replace to={'/business/reports'+(rest?'?'+rest:'')}/>;}
 }
 return <ReportWorkspace {...props}/>;
}

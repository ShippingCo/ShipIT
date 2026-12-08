import React,{useRef} from 'react';
import {Msym} from '../components/m3/Icon';
import './report-tile.css';

/**
 * One card for every report on the Reports page.
 *
 * Built from two 21st.dev references, redrawn in the app's own tokens:
 * - HextaUI "Spotlight Card" (21st.dev/@preetsuthar17/components/spotlight-card): a soft
 *   indigo light follows the pointer across the card. Here the position is written to CSS
 *   variables on the element, so moving the mouse never re-renders the page.
 * - ReUI "Statistics Card 10" (21st.dev/@sean0205/components/statistics-card-10): icon and
 *   name on top, the figure large in the middle, a short qualifier under it.
 *
 * A report with a live figure shows it; a report that keeps its own dates shows what it
 * gives you instead (`tag`), so every card has the same shape and height.
 */
export function ReportTile({icon,title,description,metric,detail,tag,onClick}:{
 icon:string;title:string;description:string;metric?:React.ReactNode;detail?:React.ReactNode;tag?:string;onClick:()=>void;
}){
 const ref=useRef<HTMLButtonElement>(null);
 const follow=(event:React.PointerEvent)=>{const el=ref.current;if(!el)return;const box=el.getBoundingClientRect();
  el.style.setProperty('--spot-x',`${event.clientX-box.left}px`);el.style.setProperty('--spot-y',`${event.clientY-box.top}px`);};
 return <button ref={ref} type="button" className="report-tile" onPointerMove={follow} onClick={onClick}>
  <span className="report-tile-top">
   <span className="report-tile-icon"><Msym name={icon}/></span>
   <span className="report-tile-go" aria-hidden="true"><Msym name="arrow_forward"/></span>
  </span>
  <span className="report-tile-figure">
   {metric!==undefined?<><span className="report-tile-metric">{metric}</span>{detail&&<span className="report-tile-detail">{detail}</span>}</>
    :tag&&<span className="report-tile-tag">{tag}</span>}
  </span>
  <span className="report-tile-title">{title}</span>
  <span className="report-tile-desc">{description}</span>
 </button>;
}

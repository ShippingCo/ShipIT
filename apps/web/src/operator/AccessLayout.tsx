import {useEffect, useId, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {RouteMap, journeys} from './RouteMap';
import {stages} from '../public/catalog';
import './counter-identity.css';

/**
 * The three stages a parcel passes through, and the WhatsApp update the customer gets at each.
 * The update names are message kinds the product sends (README: booking confirmation,
 * out-for-delivery, delivery). They are labels for the drawing, not anyone's real messages.
 */
const chapters = [
  {...stages[0], update: 'Booking confirmed'},
  {...stages[1], update: 'Out for delivery'},
  {...stages[2], update: 'Delivered'},
];

/** Each stage holds for this long before the parcel moves on, unless a person has picked one. */
const STAGE_MS = 7000;

/** The mark, in the Ocean SaaS blue: a parcel's three layers, lit from above. */
export function ParcelMark() {
  const id = useId().replace(/:/g, '');
  return <svg viewBox="0 0 40 40" width="36" height="36" fill="none" aria-hidden="true" className="parcel-mark">
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="40" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#0081c6"/><stop offset="1" stopColor="#004673"/>
      </linearGradient>
    </defs>
    <rect width="40" height="40" rx="11" fill={`url(#${id})`}/>
    <rect x=".5" y=".5" width="39" height="39" rx="10.5" stroke="white" strokeOpacity=".18"/>
    <path d="m8 15 12-6 12 6-12 6zM8 19l12 6 12-6M8 23l12 6 12-6" stroke="white" strokeWidth="2.25" strokeLinejoin="round"/>
  </svg>;
}

/**
 * What the software does, as the route a parcel takes across the country.
 *
 * The panel is deep water: the Ocean SaaS blue at its darkest, with a dotted map of the
 * subcontinent (RouteMap). One parcel at a time is booked in one city and delivered in another,
 * and at every stage the customer's WhatsApp update appears beside the city it happened in,
 * without anyone at the shop sending it. The stage moves on its own every seven seconds, or the
 * moment a person picks one, after which it stays where they put it.
 *
 * Built from the 21st.dev "Split Login" (login-03) layout and "World Map" (world-map)
 * component, both adapted rather than installed; see RouteMap for what changed.
 */
function RoutePanel() {
  // One counter drives both: the stage is where in a lap we are, the journey is which lap.
  const [tick, setTick] = useState(0);
  const [still] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const paused = useRef(false);
  useEffect(() => {
    if (still) return;
    const timer = window.setInterval(() => { if (!paused.current) setTick(value => value + 1); }, STAGE_MS);
    return () => window.clearInterval(timer);
  }, [still]);
  const chapter = tick % chapters.length, journey = Math.floor(tick / chapters.length) % journeys.length;
  const choose = (index: number) => { paused.current = true; setTick(value => value - (value % chapters.length) + index); };
  return <aside className="access-panel" aria-label="What ShippingCo does">
    <div className="panel-stage"><RouteMap journey={journey} chapter={chapter} still={still}/></div>
    <div className="panel-copy">
      <p className="panel-headline">Book it once. Every update after that reaches your customer on WhatsApp.</p>
      <ol className="route" aria-label="A parcel’s route" style={{'--route-at': chapter} as CSSProperties}>
        {chapters.map((item, index) => {
          const now = index === chapter, reached = index <= chapter;
          return <li key={item.name} className={'route-stop' + (reached ? ' is-reached' : '') + (now ? ' is-now' : '')}>
            <button type="button" className="route-pick" aria-pressed={now} onClick={() => choose(index)}>
              <span className="route-node" aria-hidden="true"/>
              <span className="route-name">{item.name}</span>
            </button>
            <span className="workspace-visually-hidden">{item.caption} The customer gets on WhatsApp: {item.update}.</span>
          </li>;
        })}
      </ol>
      {/* One line for the stage in view, under all three: it is already read out in each stop above. */}
      <p key={chapter} className="route-caption" aria-hidden="true">{chapters[chapter].caption}</p>
    </div>
  </aside>;
}

/**
 * The brand goes back to the public site: a person who reached sign-in by mistake, or whose
 * session ended, can still find out what ShippingCo is and which plan to choose.
 */
export function AccessLayout({children,after}:{children:ReactNode;after?:ReactNode}) {
  return <main className="access-layout">
    <Link to="/" className="access-brand" aria-label="ShippingCo home"><ParcelMark/><strong>ShippingCo</strong></Link>
    <div className="access-task"><div className="access-task-stack">{children}{after}</div></div>
    <RoutePanel/>
  </main>;
}

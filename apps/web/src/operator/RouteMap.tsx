import {memo, useEffect, useRef} from 'react';
import {cities, landRows, MAP_HEIGHT, MAP_WIDTH, type City} from './subcontinent-dots';

/**
 * The sign-in panel's picture: parcels moving between Indian cities, and the WhatsApp update
 * the customer gets at each stage.
 *
 * Adapted from the 21st.dev "World Map" component (manuarora700/world-map): a dotted land map
 * with curved routes drawn over it. Kept from it: the dot grid from dotted-map, quadratic arcs
 * between real coordinates, the pulsing end points. Changed for this product: the map is the
 * subcontinent rather than the world, it is precomputed (subcontinent-dots.ts) instead of
 * building a world map in the browser, the arcs are a courier network rather than a fan of
 * lines, and one parcel at a time travels the route the three stages on the panel describe.
 *
 * It is a drawing, so it is hidden from assistive technology: the stages beside it carry the
 * same story in text.
 */

type Point = readonly [number, number];

/** The trunk routes the faint network is drawn from. Real city pairs, not a claim about any shop. */
const network: readonly (readonly [City, City])[] = [
  ['Delhi', 'Mumbai'], ['Delhi', 'Kolkata'], ['Mumbai', 'Bengaluru'], ['Bengaluru', 'Chennai'],
  ['Chennai', 'Kolkata'], ['Mumbai', 'Ahmedabad'], ['Delhi', 'Jaipur'], ['Delhi', 'Lucknow'],
  ['Lucknow', 'Patna'], ['Patna', 'Kolkata'], ['Kolkata', 'Guwahati'], ['Hyderabad', 'Mumbai'],
  ['Hyderabad', 'Chennai'], ['Hyderabad', 'Nagpur'], ['Nagpur', 'Delhi'], ['Bengaluru', 'Kochi'],
  ['Kolkata', 'Bhubaneswar'], ['Bhubaneswar', 'Vizag'], ['Vizag', 'Hyderabad'], ['Pune', 'Hyderabad'],
  ['Delhi', 'Chandigarh'], ['Ahmedabad', 'Jaipur'], ['Indore', 'Nagpur'], ['Coimbatore', 'Bengaluru'],
];

/** One parcel per lap of the three stages: booked at the first city, delivered in the second. */
export const journeys: readonly (readonly [City, City])[] = [
  ['Surat', 'Kolkata'], ['Jaipur', 'Bengaluru'], ['Ahmedabad', 'Guwahati'],
  ['Pune', 'Delhi'], ['Coimbatore', 'Lucknow'], ['Indore', 'Chennai'],
];

/** The update the customer receives at each stage (README: the message kinds the product sends). */
const updates = ['Booking confirmed', 'Out for delivery', 'Delivered'] as const;

/** How long the parcel takes to cross the map. The stage itself lasts seven seconds. */
const TRAVEL_MS = 2600;

/** A quadratic arc that always bows north, so routes read as flights over the map, not cuts across it. */
function arc(from: Point, to: Point) {
  const [x1, y1] = from, [x2, y2] = to;
  const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy) || 1;
  let nx = -dy / length, ny = dx / length;
  if (ny > 0) { nx = -nx; ny = -ny; }
  const bow = length * 0.22;
  const control: Point = [(x1 + x2) / 2 + nx * bow, (y1 + y2) / 2 + ny * bow];
  return {control, d: `M${x1} ${y1}Q${control[0].toFixed(2)} ${control[1].toFixed(2)} ${x2} ${y2}`};
}

function along(from: Point, control: Point, to: Point, t: number): Point {
  const u = 1 - t;
  return [u * u * from[0] + 2 * u * t * control[0] + t * t * to[0], u * u * from[1] + 2 * u * t * control[1] + t * t * to[1]];
}

/**
 * Every dot in one short path. Each run of dots is a single line drawn with a zero-length dash
 * every unit and round caps (see .route-map-land), so ~2,900 dots cost ~150 path segments.
 */
const landPath = (() => {
  const parts: string[] = [];
  for (const [y, ...runs] of landRows)
    for (let i = 0; i < runs.length; i += 2) parts.push(`M${runs[i]} ${y}H${runs[i + 1] + 0.01}`);
  return parts.join('');
})();

const networkPaths = network.map(([a, b]) => arc(cities[a], cities[b]).d);

/** The dots, the network and the cities never change, so they render once. */
const Ground = memo(function Ground() {
  return <>
    <path d={landPath} className="route-map-land" mask="url(#route-map-fade)"/>
    <g className="route-map-network">
      {networkPaths.map((d, index) =>
        <path key={d} d={d} pathLength={1} style={{animationDelay: `${120 + index * 45}ms`}}/>)}
    </g>
    <g className="route-map-cities">
      {Object.values(cities).map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={0.36}/>)}
    </g>
  </>;
});

/** The update as it arrives on the customer's phone, set beside the city it belongs to. */
function Update({at, text}: {at: Point; text: string}) {
  // Drawn at ten times size and scaled down, so its type is set in whole pixels: browsers may
  // hold SVG text to a minimum size, which a 1.5-unit font in map units would fall under.
  // Under the city, where the route never is (every arc bows north), and kept on the map.
  const width = 21, height = 6, below = at[1] + 2.4 + height <= MAP_HEIGHT;
  const x = Math.min(Math.max(at[0] - width / 2, -1), MAP_WIDTH + 1 - width);
  const y = below ? at[1] + 2.4 : at[1] - 2.4 - height;
  // The outer group places the card; the inner one animates, because a CSS transform on an SVG
  // element replaces its transform attribute rather than adding to it.
  return <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(.1)`}>
    <g className={'route-map-update' + (below ? '' : ' is-above')}>
      <rect width={210} height={60} rx={14} className="route-map-update-card"/>
      <circle cx={31} cy={30} r={16.5} className="route-map-update-icon"/>
      <path d="M23 30l6 6 11.5-12.5" className="route-map-update-tick"/>
      <text x={56} y={26.5} className="route-map-update-title">{text}</text>
      <text x={56} y={46} className="route-map-update-note">Sent on WhatsApp</text>
      <path d="M169 40.5l4.5 4.5 9.5-9.5M178.5 45l9.5-9.5" className="route-map-update-ticks"/>
    </g>
  </g>;
}

export function RouteMap({journey, chapter, still}: {journey: number; chapter: number; still: boolean}) {
  const index = journey % journeys.length;
  const [fromName, toName] = journeys[index];
  const from = cities[fromName], to = cities[toName];
  const {d} = arc(from, to);
  const parcel = useRef<SVGGElement>(null), line = useRef<SVGPathElement>(null);

  // The parcel's crossing. One short tween on stage two, written straight to the two elements it
  // moves, so React renders nothing per frame. Every other stage just places it.
  useEffect(() => {
    const [a, b] = journeys[index], start = cities[a], end = cities[b], {control} = arc(start, end);
    const place = (t: number) => {
      const [x, y] = along(start, control, end, t);
      parcel.current?.setAttribute('transform', `translate(${x.toFixed(3)} ${y.toFixed(3)})`);
      line.current?.style.setProperty('stroke-dashoffset', String(1 - t));
    };
    if (chapter !== 1 || still) { place(chapter === 0 ? 0 : 1); return; }
    let frame = 0; const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / TRAVEL_MS), eased = t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      place(eased);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    place(0); frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [chapter, still, index]);

  const gradient = `route-map-trail-${index}`;
  return <svg className={'route-map' + (still ? ' is-still' : '')} viewBox={`-2 -2 ${MAP_WIDTH + 4} ${MAP_HEIGHT + 4}`}
    preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
    <defs>
      {/* The land fades out toward every edge of the box, the far north most of all: the map is
          about where parcels travel inside the country, not about where anything ends. */}
      <radialGradient id="route-map-fade-ramp" cx=".44" cy=".62" r=".66" fx=".44" fy=".7">
        <stop offset="0" stopColor="#fff" stopOpacity="1"/>
        <stop offset=".62" stopColor="#fff" stopOpacity=".92"/>
        <stop offset="1" stopColor="#fff" stopOpacity="0"/>
      </radialGradient>
      <mask id="route-map-fade" maskUnits="userSpaceOnUse" x="-2" y="-2" width={MAP_WIDTH + 4} height={MAP_HEIGHT + 4}>
        <rect x="-2" y="-2" width={MAP_WIDTH + 4} height={MAP_HEIGHT + 4} fill="url(#route-map-fade-ramp)"/>
      </mask>
      <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]}>
        <stop offset="0" className="route-map-trail-start"/>
        <stop offset="1" className="route-map-trail-end"/>
      </linearGradient>
    </defs>
    <Ground/>
    <g key={index} className={`route-map-journey is-stage-${chapter}`}>
      <path ref={line} d={d} pathLength={1} className="route-map-trail" stroke={`url(#${gradient})`}/>
      <g className="route-map-stop is-origin" transform={`translate(${from[0]} ${from[1]})`}>
        <circle r={2.2} className="route-map-ring"/><circle r={0.75} className="route-map-node"/>
      </g>
      <g className="route-map-stop is-destination" transform={`translate(${to[0]} ${to[1]})`}>
        <circle r={2.2} className="route-map-ring"/><circle r={0.75} className="route-map-node"/>
      </g>
      <g ref={parcel} className="route-map-parcel">
        <circle r={1.6} className="route-map-parcel-glow"/><circle r={0.62} className="route-map-parcel-core"/>
      </g>
      <Update key={chapter} at={chapter === 0 ? from : to} text={updates[chapter]}/>
    </g>
  </svg>;
}

'use client';

import { JOURNEY_STEPS, type JourneyTripStatus, journeyStep } from '@routo/shared';
import { useEffect, useRef, useState } from 'react';
import type { SharedTrip } from '../lib/track.ts';

/** Leaflet, loaded from its CDN once, the same map the passenger app shows (D79). */
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist';
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
/** How often the page asks where the car is. */
const REFRESH_MS = 15_000;

type Leaflet = {
  map: (el: HTMLElement, o: object) => { setView: (c: number[], z: number) => unknown; fitBounds: (b: number[][], o: object) => void; panTo: (c: number[]) => void; getBounds: () => { contains: (c: number[]) => boolean }; removeLayer: (l: unknown) => void };
  tileLayer: (u: string, o: object) => { addTo: (m: unknown) => void };
  polyline: (p: number[][], o: object) => { addTo: (m: unknown) => { setLatLngs: (p: number[][]) => void } };
  circleMarker: (c: number[], o: object) => { bindTooltip: (t: string, o?: object) => { addTo: (m: unknown) => unknown } };
  marker: (c: number[], o: object) => { addTo: (m: unknown) => { setLatLng: (c: number[]) => void } };
  divIcon: (o: object) => unknown;
};

function loadLeaflet(): Promise<Leaflet> {
  const w = window as unknown as { L?: Leaflet };
  if (w.L) return Promise.resolve(w.L);
  return new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = `${LEAFLET}/leaflet.css`;
    document.head.appendChild(css);
    const script = document.createElement('script');
    script.src = `${LEAFLET}/leaflet.js`;
    script.onload = () => (w.L ? resolve(w.L) : reject(new Error('no Leaflet')));
    script.onerror = () => reject(new Error('Leaflet did not load'));
    document.head.appendChild(script);
  });
}

/** The map and the line under it saying how fresh the position is; both update by themselves. */
export function TrackMap({ token, initial }: { token: string; initial: SharedTrip }) {
  const el = useRef<HTMLDivElement>(null);
  const [trip, setTrip] = useState(initial);
  const [gone, setGone] = useState(false);
  const view = useRef<{ L: Leaflet; map: ReturnType<Leaflet['map']>; trail: { setLatLngs: (p: number[][]) => void }; car: { setLatLng: (c: number[]) => void } | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadLeaflet().then((L) => {
      if (cancelled || el.current === null || view.current !== null) return;
      const map = L.map(el.current, { zoomControl: true, scrollWheelZoom: false });
      L.tileLayer(TILES, { maxZoom: 18, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
      const trail = L.polyline([], { color: '#168C88', weight: 4 }).addTo(map);
      for (const stop of [initial.pickup, initial.drop]) {
        L.circleMarker([stop.lat, stop.lng], { radius: 6, color: '#10264A', fillColor: '#fff', fillOpacity: 1 }).bindTooltip(stop.hub).addTo(map);
      }
      const points = [[initial.pickup.lat, initial.pickup.lng], [initial.drop.lat, initial.drop.lng]];
      if (initial.live.position) points.push([initial.live.position.lat, initial.live.position.lng]);
      map.fitBounds(points, { padding: [32, 32], maxZoom: 14 });
      view.current = { L, map, trail, car: null };
      setTrip((t) => ({ ...t }));
    });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  // Draw the latest position and trail whenever they change.
  useEffect(() => {
    const v = view.current;
    if (v === null) return;
    v.trail.setLatLngs(trip.live.trail);
    const p = trip.live.position;
    if (p !== null) {
      if (v.car === null) {
        v.car = v.L.marker([p.lat, p.lng], { icon: v.L.divIcon({ className: 'track-car', iconSize: [18, 18] }), title: 'The car' }).addTo(v.map);
      } else {
        v.car.setLatLng([p.lat, p.lng]);
      }
      // Follow the car only when it leaves the view, so the stops stay in sight.
      if (!v.map.getBounds().contains([p.lat, p.lng])) v.map.panTo([p.lat, p.lng]);
    }
  }, [trip]);

  useEffect(() => {
    if (trip.live.status === 'completed' || trip.live.status === 'cancelled' || gone) return;
    const timer = setInterval(() => {
      void fetch(`/track/${token}/data`, { cache: 'no-store' })
        .then(async (r) => {
          if (r.status === 404) setGone(true);
          else if (r.ok) setTrip((await r.json()) as SharedTrip);
        })
        .catch(() => undefined);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [token, trip.live.status, gone]);

  const p = trip.live.position;
  const minutesAgo = p === null ? null : Math.max(0, Math.round((Date.now() - new Date(p.recorded_at).getTime()) / 60_000));
  const status = gone
    ? 'This link has now expired.'
    : trip.live.status === 'in_progress'
      ? p === null
        ? 'The trip has started. The car appears when its location arrives.'
        : `On the way. Position from ${minutesAgo === 0 ? 'just now' : minutesAgo === 1 ? '1 minute ago' : `${minutesAgo} minutes ago`}.`
      : trip.live.status === 'completed'
        ? 'The trip has ended.'
        : trip.live.status === 'cancelled'
          ? 'This trip was cancelled.'
          : 'The car appears here once the driver starts the trip.';

  return (
    <>
      <div ref={el} className="track-map" role="img" aria-label="Map of the trip with the car's position" />
      <p className="track-status" aria-live="polite">
        {status}
      </p>
      <JourneyProgress status={trip.live.status} />
    </>
  );
}

/**
 * The same Pickup / On the road / Arrived bar as the passenger app's Live
 * journey screen: one continuous track from the first dot to the last, filled
 * up to the current step, equal dots on its centre line, and labels of one
 * size centred under them (only the current one is set heavier).
 */
function JourneyProgress({ status }: { status: JourneyTripStatus }) {
  const current = journeyStep(status);
  if (current < 0) return null;
  const n = JOURNEY_STEPS.length;
  const edge = `${50 / n}%`;
  return (
    <div className="journey" role="progressbar" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={current} aria-valuetext={JOURNEY_STEPS[current]}>
      <div className="journey-bar" aria-hidden="true">
        <span className="journey-track" style={{ left: edge, right: edge }} />
        {current > 0 && <span className="journey-track journey-fill" style={{ left: edge, width: `${(current * 100) / n}%` }} />}
        {JOURNEY_STEPS.map((step, i) => (
          <span key={step} className="journey-cell">
            <span className={`journey-dot${i < current ? ' is-done' : ''}${i === current ? ' is-now' : ''}`} />
          </span>
        ))}
      </div>
      <ol className="journey-labels">
        {JOURNEY_STEPS.map((step, i) => (
          <li key={step} className={i === current ? 'is-now' : i < current ? 'is-done' : undefined} aria-current={i === current ? 'step' : undefined}>
            {step}
          </li>
        ))}
      </ol>
    </div>
  );
}

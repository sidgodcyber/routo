import { BRAND } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { type City, type Hub, type Route, type RouteStop, duration, fetchCities, fetchHubs, fetchRoutes, pinLink, referenceFare } from '../../../lib/network.ts';
import { requireAdmin } from '../../../lib/session.ts';
import {
  addCityAction,
  addRouteAction,
  addStopAction,
  moveStopAction,
  removeStopAction,
  saveHubAction,
  setHubOpenAction,
  updateRouteAction,
  updateStopTimesAction,
} from './actions.ts';

export const metadata: Metadata = { title: 'Routes and hubs' };

/**
 * Where passengers are picked up and drops them (rule 3, D85): the routes with
 * their stops in travel order, and the hubs with their pins.
 */
export default async function NetworkPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { client } = await requireAdmin();
  const tab = (await searchParams).tab === 'hubs' ? 'hubs' : 'routes';
  const [routes, hubs, cities] = await Promise.all([fetchRoutes(client), fetchHubs(client), fetchCities(client)]);
  const closed = hubs.filter((h) => !h.isActive).length;
  const noFare = routes.filter((r) => r.referenceFarePaise === null).length;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Routes and hubs</h1>
          <p className="sub">
            {routes.length} {routes.length === 1 ? 'route' : 'routes'}, {hubs.length} {hubs.length === 1 ? 'hub' : 'hubs'}
            {closed > 0 && `, ${closed} closed`}.{' '}
            {noFare > 0 && `${noFare} ${noFare === 1 ? 'route has' : 'routes have'} no reference fare, so no return deals there yet.`}
          </p>
        </div>
      </div>

      <nav className="tabs" aria-label="Routes and hubs">
        <Link href="/network" aria-current={tab === 'routes' ? 'page' : undefined}>
          Routes <span className="num">{routes.length}</span>
        </Link>
        <Link href="/network?tab=hubs" aria-current={tab === 'hubs' ? 'page' : undefined}>
          Hubs <span className="num">{hubs.length}</span>
        </Link>
      </nav>

      {tab === 'routes' ? <Routes routes={routes} hubs={hubs} cities={cities} /> : <Hubs hubs={hubs} cities={cities} />}
    </>
  );
}

function Routes({ routes, hubs, cities }: { routes: Route[]; hubs: Hub[]; cities: City[] }) {
  const openHubs = hubs.filter((h) => h.isActive);
  return (
    <div className="stack">
      {routes.map((r) => (
        <section key={r.id} className="route-card" aria-labelledby={`route-${r.id}`}>
          <div className="route-head">
            <h2 id={`route-${r.id}`}>
              {r.origin} to {r.destination}
            </h2>
            {!r.isActive && <span className="pill">Closed</span>}
          </div>
          <p className="facts">
            <span>{r.distanceKm} km</span>
            <span>Usually {duration(r.typicalMinutes)}</span>
            <span className={r.referenceFarePaise === null ? 'soon' : undefined}>{referenceFare(r.referenceFarePaise)}</span>
          </p>

          <div className="route-stops">
            <StopList route={r} kind="pickup" />
            <StopList route={r} kind="drop" />
          </div>

          <div className="route-forms">
            <details className="panel">
              <summary>Add a stop</summary>
              <ActionForm action={addStopAction} hidden={{ routeId: r.id }} submit="Add stop">
                <div className="form-row">
                  <label className="field grow">
                    <span>Hub</span>
                    <select name="hubId" className="input" required defaultValue="">
                      <option value="" disabled>
                        Choose
                      </option>
                      {openHubs
                        .filter((h) => !r.stops.some((s) => s.hubId === h.id))
                        .map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name}, {h.cityName}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>As</span>
                    <select name="kind" className="input" defaultValue="pickup">
                      <option value="pickup">Pickup</option>
                      <option value="drop">Drop</option>
                    </select>
                  </label>
                  <label className="field narrow">
                    <span>Minutes after first pickup</span>
                    <input name="offsetMinutes" className="input num" inputMode="numeric" required defaultValue="0" />
                  </label>
                </div>
                <p className="muted">It goes last among the route’s pickups or drops; move it after.</p>
              </ActionForm>
            </details>
            {r.stops.length > 0 && (
              <details className="panel">
                <summary>Change stop times</summary>
                <ActionForm action={updateStopTimesAction} hidden={{ routeId: r.id }} submit="Save times">
                  <div className="form-row">
                    {r.stops.map((s) => (
                      <label key={s.hubId} className="field narrow">
                        <span>
                          {s.name} <span className="muted">({s.kind})</span>
                        </span>
                        <input name={`offset:${s.hubId}`} className="input num" inputMode="numeric" required defaultValue={s.offsetMinutes} />
                      </label>
                    ))}
                  </div>
                  <p className="muted">Minutes after the first pickup. New trips use them to suggest each stop’s time; trips already listed keep theirs.</p>
                </ActionForm>
              </details>
            )}
            <details className="panel">
              <summary>Change the route</summary>
              <ActionForm action={updateRouteAction} hidden={{ id: r.id }} submit="Save route">
                <div className="form-row">
                  <label className="field narrow">
                    <span>Distance (km)</span>
                    <input name="distanceKm" className="input num" inputMode="numeric" required defaultValue={r.distanceKm} />
                  </label>
                  <label className="field narrow">
                    <span>Usual time (min)</span>
                    <input name="typicalMinutes" className="input num" inputMode="numeric" required defaultValue={r.typicalMinutes} />
                  </label>
                  <label className="field narrow">
                    <span>Reference fare (₹)</span>
                    <input
                      name="referenceFare"
                      className="input num"
                      inputMode="decimal"
                      defaultValue={r.referenceFarePaise === null ? '' : String(r.referenceFarePaise / 100)}
                      placeholder="Not set"
                    />
                  </label>
                  <label className="field">
                    <span>Taking new trips</span>
                    <select name="open" className="input" defaultValue={r.isActive ? 'yes' : 'no'}>
                      <option value="yes">Yes</option>
                      <option value="no">No, closed</option>
                    </select>
                  </label>
                </div>
                <p className="muted">The reference fare is the regular seat fare a return deal is compared with (rule 7). Set it to a fare {BRAND.name} has decided on.</p>
              </ActionForm>
            </details>
          </div>
        </section>
      ))}

      <div className="route-forms">
        <details className="panel">
          <summary>Add a route</summary>
          <ActionForm action={addRouteAction} submit="Add route">
            <div className="form-row">
              <CitySelect name="originCityId" label="From" cities={cities} />
              <CitySelect name="destCityId" label="To" cities={cities} />
              <label className="field narrow">
                <span>Distance (km)</span>
                <input name="distanceKm" className="input num" inputMode="numeric" required />
              </label>
              <label className="field narrow">
                <span>Usual time (min)</span>
                <input name="typicalMinutes" className="input num" inputMode="numeric" required />
              </label>
            </div>
            <p className="muted">One direction only: add the way back as its own route.</p>
          </ActionForm>
        </details>
        <details className="panel">
          <summary>Add a city</summary>
          <ActionForm action={addCityAction} submit="Add city">
            <div className="form-row">
              <label className="field grow">
                <span>City</span>
                <input name="name" className="input" required minLength={2} maxLength={60} />
              </label>
              <label className="field grow">
                <span>State</span>
                <input name="state" className="input" required minLength={2} maxLength={60} />
              </label>
            </div>
          </ActionForm>
        </details>
      </div>
    </div>
  );
}

function CitySelect({ name, label, cities, value }: { name: string; label: string; cities: City[]; value?: string }) {
  return (
    <label className="field grow">
      <span>{label}</span>
      <select name={name} className="input" required defaultValue={value ?? ''}>
        <option value="" disabled>
          Choose
        </option>
        {cities.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}, {c.state}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One side of a route: its pickups or its drops, in travel order, each with move and remove. */
function StopList({ route, kind }: { route: Route; kind: RouteStop['kind'] }) {
  const stops = route.stops.filter((s) => s.kind === kind);
  return (
    <div>
      <h3>{kind === 'pickup' ? 'Pickups' : 'Drops'}</h3>
      {stops.length === 0 ? (
        <p className="empty-frame">None yet. Trips need at least one {kind}.</p>
      ) : (
        <ol className="stop-list">
          {stops.map((s, i) => (
            <li key={s.hubId}>
              <span className="stop-seq num">{s.seq}</span>
              <div className="stop-name">
                <div>
                  {s.name}
                  {!s.isActive && <span className="muted"> · hub closed</span>}
                </div>
                <div className="muted num">{s.offsetMinutes === 0 ? 'First' : `+${duration(s.offsetMinutes)}`}</div>
              </div>
              <div className="stop-actions">
                <ActionForm action={moveStopAction} hidden={{ routeId: route.id, hubId: s.hubId, earlier: 'yes' }} submit="↑" submitLabel={`Move ${s.name} earlier`} disabled={i === 0} className="icon-form" />
                <ActionForm action={moveStopAction} hidden={{ routeId: route.id, hubId: s.hubId, earlier: 'no' }} submit="↓" submitLabel={`Move ${s.name} later`} disabled={i === stops.length - 1} className="icon-form" />
                <ActionForm action={removeStopAction} hidden={{ routeId: route.id, hubId: s.hubId }} submit="Remove" submitLabel={`Remove ${s.name} from the route`} className="icon-form" />
              </div>
              <span className="visually-hidden">
                {i === 0 ? 'First' : `Number ${i + 1}`} of {stops.length}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Hubs({ hubs, cities }: { hubs: Hub[]; cities: City[] }) {
  return (
    <div className="stack">
      <table className="queue">
        <caption className="visually-hidden">Hubs by city</caption>
        <thead>
          <tr>
            <th scope="col" style={{ width: '36%' }}>
              Hub
            </th>
            <th scope="col" className="hide-phone">
              Pin
            </th>
            <th scope="col" className="num">
              Trips coming
            </th>
            <th scope="col">
              <span className="visually-hidden">Change</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {hubs.map((h) => (
            <tr key={h.id}>
              <td>
                <div className="name">
                  {h.name}
                  {!h.isActive && <span className="pill" style={{ marginLeft: 8 }}>Closed</span>}
                </div>
                <div className="line2">
                  {h.cityName}
                  {h.landmark !== null && <> · {h.landmark}</>}
                  {h.routes === 0 && <> · on no route</>}
                </div>
              </td>
              <td className="hide-phone">
                <a className="text-link num" href={pinLink(h.lat, h.lng)} target="_blank" rel="noreferrer noopener">
                  {h.lat.toFixed(4)}, {h.lng.toFixed(4)}
                </a>
              </td>
              <td className="num phone-wait">{h.upcomingTrips}</td>
              <td>
                <details className="row-details">
                  <summary className="text-link">Change</summary>
                  <div className="row-panel">
                    <HubForm hub={h} cities={cities} />
                    <ActionForm
                      action={setHubOpenAction}
                      hidden={{ id: h.id, open: h.isActive ? 'no' : 'yes' }}
                      submit={h.isActive ? 'Close for new trips' : 'Open again'}
                      tone={h.isActive ? 'danger' : 'default'}
                    >
                      {h.isActive && h.upcomingTrips > 0 && (
                        <p className="muted">
                          {h.upcomingTrips} {h.upcomingTrips === 1 ? 'trip still stops' : 'trips still stop'} here; closing affects only new trips.
                        </p>
                      )}
                    </ActionForm>
                  </div>
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <details className="panel">
        <summary>Add a hub</summary>
        <HubForm hub={null} cities={cities} />
      </details>
    </div>
  );
}

function HubForm({ hub, cities }: { hub: Hub | null; cities: City[] }) {
  return (
    <ActionForm action={saveHubAction} hidden={{ id: hub?.id ?? '' }} submit={hub === null ? 'Add hub' : 'Save hub'}>
      <div className="form-row">
        <label className="field grow">
          <span>Name</span>
          <input name="name" className="input" required minLength={3} maxLength={80} defaultValue={hub?.name ?? ''} placeholder="Haldwani Bus Stand" />
        </label>
        <CitySelect name="cityId" label="City" cities={cities} {...(hub !== null && { value: hub.cityId })} />
      </div>
      <div className="form-row">
        <label className="field grow">
          <span>Address</span>
          <input name="address" className="input" maxLength={200} defaultValue={hub?.address ?? ''} />
        </label>
        <label className="field grow">
          <span>Where exactly to wait</span>
          <input name="landmark" className="input" maxLength={120} defaultValue={hub?.landmark ?? ''} placeholder="Outside the main gate" />
        </label>
      </div>
      <label className="field">
        <span>Pin: latitude, longitude</span>
        <input name="pin" className="input num" required defaultValue={hub === null ? '' : `${hub.lat}, ${hub.lng}`} placeholder="29.2183, 79.5130" />
        <span className="muted">Copy it from Google Maps or OpenStreetMap after checking the spot.</span>
      </label>
    </ActionForm>
  );
}

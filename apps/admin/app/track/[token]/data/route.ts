import { fetchSharedTrip } from '../../../../lib/track.ts';

/** The family page's live data, read again every few seconds by the map. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const trip = await fetchSharedTrip(token);
  if (trip === null) return Response.json({ error: 'This link has expired or is not valid.' }, { status: 404 });
  return Response.json(trip, { headers: { 'Cache-Control': 'no-store' } });
}

import { describe, expect, it } from 'vitest';
import { type Manifest, manifestHtml, toPoint, trackingUrl } from './trips.ts';

describe('toPoint', () => {
  it('turns a phone location into a point, dropping the -1 Android uses for "unknown"', () => {
    expect(
      toPoint({ coords: { latitude: 29.2183, longitude: 79.513, accuracy: 6.5, speed: -1, heading: 270 }, timestamp: Date.UTC(2026, 11, 5, 0, 30) }),
    ).toEqual({ lat: 29.2183, lng: 79.513, accuracy_m: 6.5, speed_mps: null, heading: 270, recorded_at: '2026-12-05T00:30:00.000Z' });
  });
});

describe('trackingUrl', () => {
  const token = 'a'.repeat(64);
  it('uses the configured family page, or the dashboard beside the local Supabase', () => {
    expect(trackingUrl(token, { trackingBase: 'https://track.routo.in/t/', supabaseUrl: 'https://x.supabase.co' })).toBe(`https://track.routo.in/t/${token}`);
    expect(trackingUrl(token, { trackingBase: '', supabaseUrl: 'http://192.168.1.20:54321' })).toBe(`http://192.168.1.20:3000/track/${token}`);
  });
});

describe('manifestHtml', () => {
  const manifest: Manifest = {
    final: true,
    generated_at: '2026-12-05T00:00:00Z',
    booking_closes_at: '2026-12-04T23:30:00Z',
    passengers: [
      {
        seat_no: 2,
        seat_code: '2A',
        passenger_name: 'Neha <b>Joshi</b>',
        passenger_gender: 'female',
        women_only_adjacent: false,
        pickup_hub: 'Haldwani Bus Stand',
        pickup_at: '2026-12-05T00:50:00Z',
        drop_hub: 'Anand Vihar ISBT',
        drop_at: '2026-12-05T05:40:00Z',
        booking_code: 'RTAB2C3D',
      },
    ],
  };

  it('lists each passenger with seat, stops and times in India, with names escaped', () => {
    const html = manifestHtml(manifest, { route: 'Haldwani to Delhi', departureAt: '2026-12-05T00:30:00Z', vehicle: 'Toyota Innova Crysta' });
    expect(html).toContain('Passenger list: Haldwani to Delhi');
    expect(html).toContain('Neha &lt;b&gt;Joshi&lt;/b&gt;');
    expect(html).not.toContain('<b>Joshi</b>');
    expect(html).toContain('06:20'); // 00:50 UTC is 06:20 in India
    expect(html).toContain('1 passenger');
    expect(html).not.toContain('not final');
  });

  it('says when the list is not final yet', () => {
    const html = manifestHtml({ ...manifest, final: false }, { route: 'Haldwani to Delhi', departureAt: '2026-12-05T00:30:00Z', vehicle: 'Toyota' });
    expect(html).toContain('not final until bookings close');
  });
});

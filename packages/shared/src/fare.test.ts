import { describe, expect, it } from 'vitest';
import { NO_SEAT_ADJUSTMENTS, quoteSeats, seatPrice, splitPrice, sumBreakdowns } from './fare.ts';
import { formatINR, percentOf, rupeesToPaise } from './money.ts';
import { DEFAULT_PLATFORM_SETTINGS } from './settings.ts';

const rates = {
  gstRateBps: DEFAULT_PLATFORM_SETTINGS.gstRateBps,
  commissionBps: DEFAULT_PLATFORM_SETTINGS.commissionBps,
};

describe('splitPrice', () => {
  it('splits the Rs 650 seat from the plan: fare 619.05, GST 30.95, commission 74.29, driver 544.76', () => {
    expect(splitPrice(65_000, rates)).toEqual({
      pricePaise: 65_000,
      farePaise: 61_905,
      gstPaise: 3_095,
      commissionPaise: 7_429,
      driverNetPaise: 54_476,
    });
  });

  it('charges the passenger exactly the listed price', () => {
    for (const price of [65_000, 85_000, 72_000, 99_999, 1]) {
      const split = splitPrice(price, rates);
      expect(split.farePaise + split.gstPaise).toBe(price);
    }
  });

  it('keeps both identities for every price from Rs 1 to Rs 3,000 and several rates', () => {
    const rateSets = [
      rates,
      { gstRateBps: 0, commissionBps: 1200 },
      { gstRateBps: 500, commissionBps: 0 },
      { gstRateBps: 500, commissionBps: 2000 },
      { gstRateBps: 1200, commissionBps: 1500 },
      { gstRateBps: 1800, commissionBps: 2000 },
    ];
    const failures: string[] = [];
    let checked = 0;
    for (const set of rateSets) {
      for (let price = 100; price <= 300_000; price += 37) {
        const s = splitPrice(price, set);
        checked += 1;
        if (
          s.pricePaise !== s.farePaise + s.gstPaise ||
          s.driverNetPaise !== s.farePaise - s.commissionPaise ||
          s.gstPaise < 0 ||
          s.commissionPaise < 0 ||
          s.driverNetPaise < 0
        ) {
          failures.push(`${price} @ ${JSON.stringify(set)} -> ${JSON.stringify(s)}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(40_000);
    expect(failures).toEqual([]);
  });

  it('backs GST out of the price rather than adding it on top', () => {
    // Rs 105 at 5% is Rs 100 fare + Rs 5 GST, not Rs 105 + 5%.
    const split = splitPrice(10_500, { gstRateBps: 500, commissionBps: 0 });
    expect(split.farePaise).toBe(10_000);
    expect(split.gstPaise).toBe(500);
  });

  it('charges commission on the fare, not on the GST', () => {
    const split = splitPrice(10_500, { gstRateBps: 500, commissionBps: 1200 });
    expect(split.commissionPaise).toBe(1_200); // 12% of Rs 100, not of Rs 105
    expect(split.driverNetPaise).toBe(8_800);
  });

  it('has no GST when the rate is zero', () => {
    const split = splitPrice(65_000, { gstRateBps: 0, commissionBps: 1200 });
    expect(split.farePaise).toBe(65_000);
    expect(split.gstPaise).toBe(0);
  });

  it('rejects prices that are zero, negative or not whole paise', () => {
    expect(() => splitPrice(0, rates)).toThrow(RangeError);
    expect(() => splitPrice(-100, rates)).toThrow(RangeError);
    expect(() => splitPrice(650.5, rates)).toThrow(RangeError);
    expect(() => splitPrice(Number.NaN, rates)).toThrow(RangeError);
  });

  it('rejects a commission above 20%', () => {
    expect(() => splitPrice(65_000, { gstRateBps: 500, commissionBps: 2001 })).toThrow(/20%/);
  });
});

describe('quoteSeats', () => {
  it('totals are the exact sum of the seats', () => {
    const quote = quoteSeats([70_000, 65_000, 60_000], rates);
    expect(quote.seats).toHaveLength(3);
    expect(quote.total.pricePaise).toBe(195_000);
    expect(quote.total).toEqual(sumBreakdowns(quote.seats));
    expect(quote.total.pricePaise).toBe(quote.total.farePaise + quote.total.gstPaise);
    expect(quote.total.driverNetPaise).toBe(quote.total.farePaise - quote.total.commissionPaise);
  });

  it('prices each seat on its own, so removing a seat removes exactly its share', () => {
    const three = quoteSeats([65_000, 65_000, 65_000], rates);
    const two = quoteSeats([65_000, 65_000], rates);
    const one = splitPrice(65_000, rates);
    expect(three.total.farePaise - two.total.farePaise).toBe(one.farePaise);
    expect(three.total.gstPaise - two.total.gstPaise).toBe(one.gstPaise);
    expect(three.total.commissionPaise - two.total.commissionPaise).toBe(one.commissionPaise);
  });

  it('refuses an empty booking and more than 6 seats', () => {
    expect(() => quoteSeats([], rates)).toThrow(/at least one seat/);
    expect(() => quoteSeats(Array.from({ length: 7 }, () => 65_000), rates)).toThrow(/at most 6/);
    expect(quoteSeats(Array.from({ length: 6 }, () => 65_000), rates).total.pricePaise).toBe(390_000);
  });
});

describe('seatPrice', () => {
  const adjustments = { frontPremiumPaise: 5_000, thirdRowDiscountPaise: 10_000 };

  it('adds the front premium and takes off the third-row discount', () => {
    expect(seatPrice(65_000, 'front', adjustments)).toBe(70_000);
    expect(seatPrice(65_000, 'middle', adjustments)).toBe(65_000);
    expect(seatPrice(65_000, 'third_row', adjustments)).toBe(55_000);
  });

  it('is the base price everywhere when there are no adjustments', () => {
    for (const seatClass of ['front', 'middle', 'third_row'] as const) {
      expect(seatPrice(65_000, seatClass)).toBe(65_000);
      expect(seatPrice(65_000, seatClass, NO_SEAT_ADJUSTMENTS)).toBe(65_000);
    }
  });

  it('rejects a discount that would make the seat free, and negative adjustments', () => {
    expect(() => seatPrice(10_000, 'third_row', { frontPremiumPaise: 0, thirdRowDiscountPaise: 10_000 })).toThrow(
      /greater than zero/,
    );
    expect(() => seatPrice(65_000, 'front', { frontPremiumPaise: -1, thirdRowDiscountPaise: 0 })).toThrow(RangeError);
  });
});

describe('money helpers', () => {
  it('rounds halves up', () => {
    expect(percentOf(5, 5_000)).toBe(3); // 2.5 -> 3
    expect(percentOf(4, 1_000)).toBe(0); // 0.4 -> 0
    expect(percentOf(15, 1_000)).toBe(2); // 1.5 -> 2
  });

  it('formats rupees the Indian way', () => {
    expect(formatINR(65_000)).toBe('₹650');
    expect(formatINR(61_905)).toBe('₹619.05');
    expect(formatINR(12_500_000)).toBe('₹1,25,000');
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(-10_000)).toBe('-₹100');
  });

  it('converts rupees to paise without floating point drift', () => {
    expect(rupeesToPaise(650)).toBe(65_000);
    expect(rupeesToPaise(619.05)).toBe(61_905);
    expect(rupeesToPaise(0.29)).toBe(29);
  });
});

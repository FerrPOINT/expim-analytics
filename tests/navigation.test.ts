import { describe, expect, test } from 'vitest';
import { readPeriod, readRoute, routeHash } from '../src/client/navigation.ts';

describe('navigation', () => {
  test('round trips a filtered journal link', () => {
    const filter = { productId: 42, marketplace: 'Wildberries' as const };
    expect(readRoute(routeHash('operations', filter))).toEqual({ view: 'operations', filter });
    expect(routeHash('inventory', filter)).toBe('#inventory');
  });

  test('ignores malformed and unrelated route parameters', () => {
    expect(readRoute('#operations?productId=1e2&marketplace=Other')).toEqual({ view: 'operations', filter: {} });
    expect(readRoute('#operations?productId=2147483648')).toEqual({ view: 'operations', filter: {} });
    expect(readRoute('#inventory?productId=1')).toEqual({ view: 'inventory', filter: {} });
    expect(readRoute('#unknown')).toEqual({ view: 'overview', filter: {} });
  });

  test('validates bookmarked dates and their order', () => {
    expect(readPeriod('?from=2026-12-01&to=2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(readPeriod('?from=2026-02-30&to=2026-03-01')).toBeUndefined();
    expect(readPeriod('?from=2026-12-31&to=2026-12-01')).toBeUndefined();
    expect(readPeriod('?from=2026-12-01')).toBeUndefined();
  });
});

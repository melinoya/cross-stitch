import { describe, expect, it } from 'vitest';
import { parseRoute, routeToHash, type Route } from '../../src/ui/router';

describe('parseRoute', () => {
  it('reads every route form', () => {
    expect(parseRoute('#/')).toEqual({ name: 'list' });
    expect(parseRoute('#/upload')).toEqual({ name: 'upload' });
    expect(parseRoute('#/chart/abc')).toEqual({ name: 'chart', id: 'abc', tab: 'scheme' });
    expect(parseRoute('#/chart/abc/key')).toEqual({ name: 'chart', id: 'abc', tab: 'key' });
    expect(parseRoute('#/chart/abc/edit-key')).toEqual({ name: 'key-edit', id: 'abc' });
  });

  it('treats an empty or unknown hash as the list', () => {
    for (const h of ['', '#', '#/nope', '#/chart', '#/chart/', '#/chart/abc/zzz', '#/upload/x', 'garbage', '#/chart/%E0%A4%A']) {
      expect(parseRoute(h)).toEqual({ name: 'list' });
    }
  });

  it('decodes ids', () => {
    expect(parseRoute('#/chart/a%2Fb%20c/key')).toEqual({ name: 'chart', id: 'a/b c', tab: 'key' });
  });
});

describe('routeToHash', () => {
  it('round-trips every form', () => {
    for (const h of ['#/', '#/upload', '#/chart/abc', '#/chart/abc/key', '#/chart/abc/edit-key']) {
      expect(routeToHash(parseRoute(h))).toBe(h);
    }
  });

  it('encodes ids and round-trips routes', () => {
    const routes: Route[] = [
      { name: 'list' },
      { name: 'upload' },
      { name: 'chart', id: 'a/b c?#', tab: 'scheme' },
      { name: 'chart', id: '3f1c-uuid', tab: 'key' },
      { name: 'key-edit', id: 'a/b' },
    ];
    expect(routeToHash(routes[2])).toBe('#/chart/a%2Fb%20c%3F%23');
    for (const r of routes) expect(parseRoute(routeToHash(r))).toEqual(r);
  });
});

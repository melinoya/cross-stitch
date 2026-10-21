// Hash routes: '#/' | '#/upload' | '#/chart/<id>' | '#/chart/<id>/key' | '#/chart/<id>/edit-key'.
// Hash routing works on GitHub Pages under any base path and offline.
import { useEffect, useState } from 'react';

export type Route =
  | { name: 'list' }
  | { name: 'upload' }
  | { name: 'chart'; id: string; tab: 'scheme' | 'key' }
  | { name: 'key-edit'; id: string };

const LIST: Route = { name: 'list' };

const decode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** Any hash that is not one of the forms above is the list. */
export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#?\/?/, '').split('/');
  if (parts.length === 1 && parts[0] === '') return LIST;
  if (parts.length === 1 && parts[0] === 'upload') return { name: 'upload' };
  if (parts[0] !== 'chart' || parts.length < 2 || parts.length > 3 || parts[1] === '') return LIST;
  const id = decode(parts[1]);
  if (id === null) return LIST;
  if (parts.length === 2) return { name: 'chart', id, tab: 'scheme' };
  if (parts[2] === 'key') return { name: 'chart', id, tab: 'key' };
  if (parts[2] === 'edit-key') return { name: 'key-edit', id };
  return LIST;
}

export function routeToHash(r: Route): string {
  switch (r.name) {
    case 'list':
      return '#/';
    case 'upload':
      return '#/upload';
    case 'chart':
      return `#/chart/${encodeURIComponent(r.id)}${r.tab === 'key' ? '/key' : ''}`;
    case 'key-edit':
      return `#/chart/${encodeURIComponent(r.id)}/edit-key`;
  }
}

/**
 * Sets the hash; the 'hashchange' listener in useRoute picks it up.
 * `replace` swaps the current history entry (tab switches, leaving a finished
 * screen) so «Назад» does not walk back into it.
 */
export function navigate(r: Route, replace = false): void {
  const hash = routeToHash(r);
  if (replace) location.replace(hash);
  else location.hash = hash;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(location.hash));
    addEventListener('hashchange', onChange);
    onChange();
    return () => removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

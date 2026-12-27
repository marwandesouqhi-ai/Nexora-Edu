import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Moves between the public pages without reloading the site, so the header stays and no loading placeholder flashes.
 * Every other link (the account, an open portal with a running exam, the static subject pages, the teacher site) is a
 * normal page load.
 */
const PUBLIC = new Set(['/', '/explore', '/pricing', '/terms', '/refund', '/contact', '/privacy']);
const isTeacher = (path: string) => /^\/teacher\/[^/]+$/.test(path);
/** The subject guide is part of the app; the pages of one subject (/subjects/math/) are static. */
export const isSubjectsGuide = (path: string) => path === '/subjects' || path === '/subjects/class' || path.startsWith('/subjects/class/');
const canLeave = (path: string) => PUBLIC.has(path) || isTeacher(path) || isSubjectsGuide(path);
const canEnter = (path: string) => canLeave(path) || path === '/portal';

export const cleanPath = (pathname: string) => pathname.replace(/\/+$/, '') || '/';
const here = () => cleanPath(window.location.pathname);
const address = () => window.location.pathname + window.location.search;

/** The address a link leads to when this module can open it, otherwise null. */
function innerLink(target: EventTarget | null): URL | null {
  const a = target instanceof Element ? target.closest('a') : null;
  if (!a?.href || (a.target && a.target !== '_self') || a.hasAttribute('download')) return null;
  const url = new URL(a.href);
  return url.origin === window.location.origin && canEnter(cleanPath(url.pathname)) ? url : null;
}

/** The current page as { path, key }; `key` changes on every visit. `prefetch` loads the code of a page ahead of the click. */
export function useNavigation(prefetch: (path: string) => void): { path: string; key: number } {
  const [page, setPage] = useState(() => ({ path: here(), key: 0 }));
  const shown = useRef(address());
  const toTop = useRef(false);

  useEffect(() => {
    const show = (scroll: boolean) => {
      shown.current = address();
      toTop.current = scroll;
      // a transition keeps the old page on screen until the code of the new one is ready
      startTransition(() => setPage((p) => ({ path: here(), key: p.key + 1 })));
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const url = innerLink(e.target);
      if (!url || !canLeave(here())) return;
      if (url.hash && url.pathname + url.search === address()) return; // a jump inside the page
      e.preventDefault();
      if (url.href !== window.location.href) window.history.pushState(null, '', url);
      show(true);
    };
    const onPop = () => {
      if (address() === shown.current) return;
      if (canEnter(here())) show(false);
      else window.location.reload();
    };
    const onHover = (e: Event) => {
      const url = innerLink(e.target);
      if (url) prefetch(cleanPath(url.pathname));
    };
    document.addEventListener('click', onClick);
    document.addEventListener('pointerover', onHover, { passive: true });
    document.addEventListener('focusin', onHover);
    window.addEventListener('popstate', onPop);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerover', onHover);
      document.removeEventListener('focusin', onHover);
      window.removeEventListener('popstate', onPop);
    };
  }, [prefetch]);

  useLayoutEffect(() => {
    if (!toTop.current) return;
    toTop.current = false;
    const anchor = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
    if (anchor) anchor.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [page.key]);

  return page;
}

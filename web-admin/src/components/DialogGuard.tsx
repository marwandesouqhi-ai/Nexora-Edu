import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])';

/** Open dialogs, the one on top last: only that one answers the keyboard. */
const open: HTMLElement[] = [];
let ids = 0;

/**
 * First child of a dialog's box. Marks the box as a dialog named by its own aria-label or else its heading, keeps Tab inside it,
 * closes it on Escape (unless `locked`), and gives the focus back to where it was.
 */
export function DialogGuard({ onClose, locked = false, label }: { onClose: () => void; locked?: boolean; label?: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  const latest = useRef({ onClose, locked });
  latest.current = { onClose, locked };

  // every render: the heading changes with the steps of a dialog
  useEffect(() => {
    const box = mark.current?.parentElement;
    if (!box) return;
    const name = label || box.getAttribute('aria-label');
    const heading = name ? null : box.querySelector('h1,h2,h3,h4');
    if (heading) {
      heading.id ||= `dialog-title-${++ids}`;
      box.setAttribute('aria-labelledby', heading.id);
    } else {
      box.removeAttribute('aria-labelledby');
      if (name) box.setAttribute('aria-label', name);
    }
  });

  useEffect(() => {
    const box = mark.current?.parentElement;
    if (!box) return;
    const before = document.activeElement as HTMLElement | null;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.tabIndex = -1;
    box.style.outline = 'none';
    open.push(box);
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (open[open.length - 1] !== box) return;
      if (e.key === 'Escape' && !e.isComposing) {
        if (!latest.current.locked) latest.current.onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      const at = document.activeElement;
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) e.preventDefault();
      else if (!box.contains(at) || at === (e.shiftKey ? first : last) || (e.shiftKey && at === box)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      open.splice(open.indexOf(box), 1);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return <span ref={mark} hidden />;
}

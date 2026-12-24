export type BootKind = 'hero' | 'content' | 'form' | 'app';

// The markup and styles live in index.html, so what shows before the app starts and what shows while it loads are the same thing.
const markup = document.querySelector('.nx-boot')?.innerHTML ?? '';

// The page's own placeholder waits 300 ms before it shows, so a fast load never flashes it (.nx-boot in index.html).
// Here only the rest of that wait is left.
const wait = () => `${Math.max(0, Math.round(300 - performance.now()))}ms`;

/** Loading placeholder in the shape of the page that is opening. */
export function BootSkeleton({ kind, label = 'جارٍ تحميل الصفحة...' }: { kind: BootKind; label?: string }) {
  return <div className={`nx-boot nx-is-${kind}`} aria-busy="true" aria-label={label} style={{ animationDelay: wait() }} dangerouslySetInnerHTML={{ __html: markup }} />;
}

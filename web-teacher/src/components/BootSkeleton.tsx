export type BootKind = 'hero' | 'content' | 'form' | 'app';

// The markup and styles live in index.html, so what shows before the app starts and what shows while it loads are the same thing.
const markup = document.querySelector('.nx-boot')?.innerHTML ?? '';

/** Loading placeholder in the shape of the page that is opening. */
export function BootSkeleton({ kind, label = 'جارٍ تحميل الصفحة...' }: { kind: BootKind; label?: string }) {
  return <div className={`nx-boot nx-is-${kind}`} aria-busy="true" aria-label={label} dangerouslySetInnerHTML={{ __html: markup }} />;
}

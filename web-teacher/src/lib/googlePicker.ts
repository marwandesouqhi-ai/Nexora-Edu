import { firebaseConfig } from './firebase';

/**
 * Google's own file picker, for importing one Google Form.
 * `drive.file` opens only the file the teacher picks, and asking for it does not sign anybody in to the platform:
 * a Firebase sign-in here could replace the password of an assistant, or create a second account.
 */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CLIENT_ID =
  import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID || '980653542081-2jtufa1qqo3f7i3rp78flunnj2dor2l7.apps.googleusercontent.com';

interface TokenResponse { access_token?: string; expires_in?: number | string; error?: string }
interface PickerData { action: string; docs?: { id: string; name?: string }[] }
interface FormsView { setFileIds(ids: string): FormsView; setMode(mode: unknown): FormsView }
interface PickerBuilder {
  addView(v: FormsView): PickerBuilder;
  setOAuthToken(t: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setLocale(l: string): PickerBuilder;
  setTitle(t: string): PickerBuilder;
  setCallback(cb: (d: PickerData) => void): PickerBuilder;
  build(): { setVisible(v: boolean): void };
}
interface GoogleGlobal {
  accounts?: {
    oauth2: {
      initTokenClient(o: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (r: TokenResponse) => void;
        error_callback: (e: { type?: string }) => void;
      }): { requestAccessToken(): void };
      hasGrantedAllScopes(r: TokenResponse, scope: string): boolean;
    };
  };
  picker?: {
    DocsView: new (view: unknown) => FormsView;
    DocsViewMode: { LIST: unknown };
    ViewId: { FORMS: unknown };
    PickerBuilder: new () => PickerBuilder;
  };
}
type GoogleWindow = Window & { google?: GoogleGlobal; gapi?: { load(name: string, o: { callback: () => void; onerror: () => void }): void } };
const w = window as unknown as GoogleWindow;

/** Its message is written for the teacher. */
export class GooglePickerError extends Error {}

const LOAD_FAILED = 'تعذر فتح نافذة Google. تحقق من الإنترنت، أو أوقف مانع الإعلانات لهذا الموقع، ثم حاول مرة أخرى.';

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      el.remove();
      reject(new GooglePickerError(LOAD_FAILED));
    };
    document.head.append(el);
  });
}

let ready: Promise<void> | null = null;
/** Call it when the dialog opens: the sign-in popup is allowed only if it opens right after the click. */
export function prepareGooglePicker(): Promise<void> {
  ready ??= Promise.all([
    w.google?.accounts ? undefined : loadScript('https://accounts.google.com/gsi/client'),
    w.google?.picker
      ? undefined
      : loadScript('https://apis.google.com/js/api.js').then(
          () => new Promise<void>((resolve, reject) => w.gapi!.load('picker', { callback: resolve, onerror: () => reject(new GooglePickerError(LOAD_FAILED)) }))
        ),
  ]).then(
    () => undefined,
    (e) => {
      ready = null; // the next click tries again
      throw e;
    }
  );
  return ready;
}

export interface GoogleGrant { token: string; expiresAt: number }

/**
 * Asks for permission in Google's popup, always with the choice of account: the forms are often on another account than
 * the teacher's sign-in, and Google's list is then just empty. Null when the teacher closes it.
 */
export async function requestGoogleGrant(): Promise<GoogleGrant | null> {
  await prepareGooglePicker();
  const oauth = w.google!.accounts!.oauth2;
  return new Promise((resolve, reject) => {
    oauth
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPE,
        prompt: 'select_account',
        callback: (r) => {
          if (r.access_token && oauth.hasGrantedAllScopes(r, SCOPE)) {
            resolve({ token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000 });
          } else {
            reject(new GooglePickerError('محتاجين موافقتك عشان نقرأ النموذج اللي هتختاره بس. حاول مرة أخرى ووافق على الإذن.'));
          }
        },
        error_callback: (e) => {
          if (e.type === 'popup_closed') resolve(null);
          else if (e.type === 'popup_failed_to_open')
            reject(new GooglePickerError('المتصفح منع فتح نافذة Google. اسمح بالنوافذ المنبثقة (Pop-ups) لهذا الموقع ثم حاول مرة أخرى.'));
          else reject(new GooglePickerError(LOAD_FAILED));
        },
      })
      .requestAccessToken();
  });
}

/** Opens the list of the teacher's forms, or only the one with `fileId`. Null when nothing was picked. */
export async function pickGoogleForm(token: string, fileId?: string): Promise<string | null> {
  await prepareGooglePicker();
  const p = w.google!.picker!;
  const view = new p.DocsView(p.ViewId.FORMS).setMode(p.DocsViewMode.LIST);
  if (fileId) view.setFileIds(fileId);
  return new Promise((resolve, reject) => {
    new p.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      // no developer key: ours is limited to other services, and the picker refuses it; the teacher's token is enough
      .setAppId(firebaseConfig.messagingSenderId) // the project number: ties the picked file to this project
      .setLocale('ar')
      .setTitle(fileId ? 'أكّد اختيار النموذج' : 'اختار النموذج')
      .setCallback((d) => {
        if (d.action === 'picked') resolve(d.docs?.[0]?.id ?? null);
        else if (d.action === 'cancel') resolve(null);
        else if (d.action === 'error') reject(new GooglePickerError(LOAD_FAILED));
      })
      .build()
      .setVisible(true);
  });
}

/** The ID inside an edit link, or a message that explains which link is needed. */
export function googleFormIdFromLink(raw: string): string {
  const input = raw.trim();
  if (/\/forms\/(u\/\d+\/)?d\/e\//i.test(input) || /forms\.gle\//i.test(input)) {
    throw new GooglePickerError('ده رابط الطلاب. افتح النموذج للتعديل وانسخ الرابط من شريط العنوان، وهيكون فيه /edit.');
  }
  const id = input.match(/\/forms\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{15,128})(?:[/?#]|$)/i)?.[1] ?? input.match(/^[A-Za-z0-9_-]{15,128}$/)?.[0];
  if (!id) throw new GooglePickerError('الرابط ده مش رابط نموذج Google. مثال: https://docs.google.com/forms/d/.../edit');
  return id;
}

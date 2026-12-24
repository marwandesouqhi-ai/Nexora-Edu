'use strict';
/**
 * WhatsApp Cloud API for the admin platform.
 *
 * Received messages and delivery states arrive on the whatsappWebhook function and are stored in
 *   whatsapp_conversations/{phone} and whatsapp_conversations/{phone}/messages/{wamid}.
 * {phone} is E.164 without "+" (201006836041). A person who hides their number behind a WhatsApp username
 * arrives with a user id only ("EG.123..."); that id is then the conversation id.
 *
 * Nothing here logs tokens, phone numbers or message text.
 */
const crypto = require('node:crypto');
const { CONTACT_UID } = require('./contact');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

/** The one place to move to a newer Graph API version (v27.0 was released 2026-11-04). */
const GRAPH_API_VERSION = 'v27.0';
/** WhatsApp Business Account: an identifier, not a secret. Needed to list the templates. */
const WABA_ID = '1155217764169792';
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT = 4096;
const ROLE_RECHECK_MS = 24 * 60 * 60 * 1000;
const CONVERSATIONS = 'whatsapp_conversations';
const STATE_PATH = ['whatsapp_state', 'status'];
const SEND_PERMISSION = 'canManageSupport';

class WhatsappError extends Error {
  constructor(code, message, graphCode = null) {
    super(message);
    this.code = code;
    this.graphCode = graphCode;
  }
}

/** The emulator never talks to Meta: it uses a local stand-in, so no test can send a real message. */
function graphBase(env = process.env) {
  if (env.FUNCTIONS_EMULATOR === 'true') return env.WHATSAPP_GRAPH_MOCK || 'http://127.0.0.1:9777';
  return 'https://graph.facebook.com';
}
const graphUrl = (path) => `${graphBase()}/${GRAPH_API_VERSION}/${path}`;

// ---- phones and ids -----------------------------------------------------------------------------------------

/** E.164 digits without "+", or null. Accepts Arabic digits, +20 / 0020 / 010... / 10... */
function normalizePhone(raw) {
  let d = String(raw ?? '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^01[0125]\d{8}$/.test(d)) return `2${d}`;
  if (/^1[0125]\d{8}$/.test(d)) return `20${d}`;
  if (/^2001[0125]\d{8}$/.test(d)) return `20${d.slice(3)}`;
  return /^[1-9]\d{9,14}$/.test(d) ? d : null;
}

const isUserId = (v) => /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]{1,128}$/.test(String(v || ''));

/** Conversation id of a chat partner given by the admin page. */
const conversationKey = (raw) => (isUserId(raw) ? String(raw) : normalizePhone(raw));

/** The ways people type the same number in the platform's own records (they are stored as typed). */
function phoneVariants(phone) {
  if (!/^\d+$/.test(phone)) return [];
  const out = [phone, `+${phone}`, `00${phone}`];
  if (/^201\d{9}$/.test(phone)) out.push(`0${phone.slice(2)}`, phone.slice(2));
  return out;
}

/** A wamid is base64 and may contain "/", which a Firestore id and a file name cannot. */
const safeId = (wamid) => String(wamid || '').replace(/\//g, '_').slice(0, 400);

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---- webhook security ---------------------------------------------------------------------------------------

/** Meta's GET handshake. Returns the challenge to echo, or null to refuse. */
function verifyChallenge(query, verifyToken) {
  const one = (k) => (typeof query?.[k] === 'string' ? query[k] : '');
  if (one('hub.mode') !== 'subscribe' || !safeEqual(one('hub.verify_token'), verifyToken)) return null;
  return one('hub.challenge');
}

const signBody = (rawBody, appSecret) => `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;

function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || !rawBody) return false;
  return safeEqual(String(header || ''), signBody(rawBody, appSecret));
}

// ---- errors in plain Arabic ---------------------------------------------------------------------------------

const GRAPH_ERRORS = {
  10: 'التوكن مفيهوش صلاحية إرسال رسائل واتساب. راجع صلاحيات System User.',
  190: 'توكن واتساب غير صالح أو انتهت مدته. حدّث WHATSAPP_TOKEN.',
  200: 'التوكن مفيهوش صلاحية على حساب واتساب ده.',
  368: 'حساب واتساب موقوف مؤقتًا بسبب مخالفة السياسات.',
  100: 'واتساب رفض الطلب لأن فيه بيانات غير صحيحة.',
  130429: 'تم الوصول للحد الأقصى للإرسال. انتظر دقيقة وحاول تاني.',
  130472: 'واتساب منع الرسالة دي عن الرقم ده.',
  130497: 'حساب واتساب غير مسموح له يراسل أرقام الدولة دي.',
  131026: 'تعذر توصيل الرسالة. غالبًا الرقم مش على واتساب.',
  131030: 'الرقم ده مش في قائمة الأرقام المسموح بيها في وضع التجربة.',
  131031: 'حساب واتساب مقفول. راجع WhatsApp Manager.',
  131037: 'اسم العرض لسه محتاج موافقة من Meta قبل الإرسال.',
  131042: 'مفيش وسيلة دفع صالحة على حساب واتساب. أضف وسيلة دفع من WhatsApp Manager.',
  131047: 'فات أكتر من 24 ساعة على آخر رسالة من العميل. ابعت قالب معتمد.',
  131048: 'واتساب حدّ من الإرسال بسبب بلاغات أو جودة الرقم.',
  131049: 'واتساب أجّل الرسالة دي للحفاظ على تجربة المستخدم. جرّب بعدين.',
  131050: 'العميل أوقف استقبال الرسائل التسويقية منك.',
  131056: 'رسائل كتير لنفس الرقم في وقت قصير. انتظر شوية.',
  132000: 'عدد متغيرات القالب غير مطابق.',
  132001: 'القالب مش موجود باللغة دي أو لسه متوافقش عليه.',
  132005: 'نص القالب بعد المتغيرات أطول من المسموح.',
  132007: 'القالب مخالف لسياسات واتساب.',
  132012: 'صيغة متغيرات القالب غير صحيحة.',
  132015: 'القالب موقوف مؤقتًا بسبب ضعف الجودة.',
  132016: 'القالب موقوف نهائيًا بسبب ضعف الجودة.',
  133010: 'رقم الهاتف مش مسجل على Cloud API.',
};
const graphErrorText = (code) => GRAPH_ERRORS[code] || `تعذر الإرسال من واتساب${code ? ` (كود ${code})` : ''}.`;

const UNSURE = 'تعذر الاتصال بواتساب، ومش مؤكد إن الطلب وصل. راجع المحادثة قبل ما تعيد المحاولة.';

/** Calls the Graph API. Throws WhatsappError with an Arabic message and Meta's code. */
async function graphRequest(fetchImpl, path, { token, method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetchImpl(graphUrl(path), {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new WhatsappError('unavailable', UNSURE);
  }
  const data = await res.json().catch(() => null);
  // a cut answer, or a server error without Meta's reason: the request may still have been carried out
  if (!data || (res.status >= 500 && !data.error)) throw new WhatsappError('unavailable', UNSURE);
  if (!res.ok || data.error) {
    const code = Number(data.error?.code) || null;
    throw new WhatsappError('failed-precondition', graphErrorText(code), code || res.status);
  }
  return data;
}

// ---- who is this number? ------------------------------------------------------------------------------------

const UNKNOWN = { senderRole: 'unknown', linkedUserId: null, linkedTeacherId: null, linkedTeacherName: null, senderRelation: null, ticketId: null, name: '' };
const millis = (v) => v?.toMillis?.() ?? 0;

/**
 * Finds the number in the platform's data: accounts (users.phone / guardianPhone), teacher workspaces
 * (teacherPhone), student records and support tickets. Most student records keep the phone encrypted with the
 * teacher's key, so those can only be recognised through the student's own account or a ticket.
 */
async function matchSender(db, phone) {
  const variants = phoneVariants(phone);
  if (!variants.length) return UNKNOWN;
  const find = (col, field) => db.collection(col).where(field, 'in', variants).limit(5).get().then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() })));
  const [users, workspaces, students, t1, t2, t3, guardians] = await Promise.all([
    find('users', 'phone'),
    find('teacher_workspaces', 'teacherPhone'),
    find('students', 'phone'),
    find('support_tickets', 'whatsappPhone'),
    find('support_tickets', 'phone'),
    find('support_tickets', 'parentPhone'),
    find('users', 'guardianPhone'),
  ]);
  const tickets = [...new Map([...t1, ...t2, ...t3].map((t) => [t.id, t])).values()].sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
  const ticketId = (tickets.find((t) => t.status !== 'RESOLVED') || tickets[0])?.id ?? null;
  const hit = (o) => ({ ...UNKNOWN, ticketId, ...o, name: String(o.name || '').slice(0, 120) });

  const teacher = users.find((u) => u.accountMode === 'TEACHER');
  if (teacher) return hit({ senderRole: 'teacher', linkedUserId: teacher.id, linkedTeacherId: teacher.id, linkedTeacherName: teacher.displayName || null, name: teacher.displayName });
  const ws = workspaces.find((w) => w.ownerUid);
  if (ws) return hit({ senderRole: 'teacher', linkedUserId: ws.ownerUid, linkedTeacherId: ws.ownerUid, linkedTeacherName: ws.teacherName || null, name: ws.teacherName });
  const account = users.find((u) => u.accountMode === 'STUDENT');
  const record = students.find((s) => s.isDeleted !== true);
  if (account || record) {
    return hit({
      senderRole: 'student',
      linkedUserId: account?.id || record?.studentUid || null,
      linkedTeacherId: record?.teacherId || null,
      linkedTeacherName: record?.teacherName || null,
      name: account?.displayName || record?.fullName,
    });
  }
  const t = tickets[0];
  if (t) {
    const isStudent = t.senderRole === 'student' || t.reporterRole === 'STUDENT' || t.reporterRole === 'GUARDIAN';
    const isParent = isStudent && ![...t1, ...t2].some((x) => x.id === t.id);
    // the contact form has no account behind it: its marker must never be linked as one
    const reporter = t.reporterUid === CONTACT_UID ? null : t.reporterUid;
    const teacherId = t.teacherId || t.affiliatedTeacherId || (isStudent ? null : reporter);
    return hit({
      senderRole: isStudent ? 'student' : 'teacher',
      senderRelation: isParent ? 'guardian' : null,
      linkedUserId: reporter || null,
      linkedTeacherId: teacherId || null,
      linkedTeacherName: t.teacherName || t.affiliatedTeacherName || (isStudent ? null : t.reporterName) || null,
      name: t.senderName || t.reporterName,
    });
  }
  const child = guardians.find((u) => u.accountMode === 'STUDENT');
  if (child) return hit({ senderRole: 'student', senderRelation: 'guardian', linkedUserId: child.id, name: child.displayName });
  return UNKNOWN;
}

const senderFields = (m, fallbackName) => ({
  senderRole: m.senderRole,
  senderRelation: m.senderRelation,
  linkedUserId: m.linkedUserId,
  linkedTeacherId: m.linkedTeacherId,
  linkedTeacherName: m.linkedTeacherName,
  senderName: m.name || fallbackName || '',
});

// ---- receiving ----------------------------------------------------------------------------------------------

const MEDIA_TYPES = ['image', 'document', 'audio', 'video', 'sticker'];
const TYPE_LABEL = { image: '📷 صورة', document: '📄 ملف', audio: '🎤 رسالة صوتية', video: '🎬 فيديو', sticker: 'ملصق', location: '📍 موقع', contacts: '👤 جهة اتصال', unsupported: 'رسالة غير مدعومة' };
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** The parts of a received message worth keeping. */
function parseMessage(m) {
  const type = String(m.type || 'unsupported').slice(0, 30);
  const out = { type, text: '' };
  if (type === 'text') out.text = str(m.text?.body, 8000);
  else if (MEDIA_TYPES.includes(type)) {
    const media = m[type] || {};
    out.text = str(media.caption, 4000);
    out.mediaId = str(media.id, 200) || null;
    out.mimeType = str(media.mime_type, 120) || null;
    out.fileName = str(media.filename, 200) || null;
  } else if (type === 'location') {
    const l = m.location || {};
    out.location = { latitude: Number(l.latitude) || 0, longitude: Number(l.longitude) || 0, name: str(l.name, 200), address: str(l.address, 300) };
    out.text = [out.location.name, out.location.address].filter(Boolean).join(' - ');
  } else if (type === 'button') out.text = str(m.button?.text, 1000);
  else if (type === 'interactive') out.text = str(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title, 1000);
  else if (type === 'reaction') out.text = str(m.reaction?.emoji, 20) || 'أزال التفاعل';
  else if (type === 'contacts') out.text = (Array.isArray(m.contacts) ? m.contacts : []).map((c) => str(c?.name?.formatted_name, 100)).filter(Boolean).join('، ').slice(0, 500);
  else if (type === 'system') out.text = str(m.system?.body, 1000);
  return out;
}

const previewOf = (p) => (['text', 'template', 'button', 'interactive', 'system'].includes(p.type) ? p.text : [TYPE_LABEL[p.type] || (p.type === 'reaction' ? 'تفاعل' : TYPE_LABEL.unsupported), p.text].filter(Boolean).join(': ')).replace(/\s+/g, ' ').trim().slice(0, 160);

/** Conversation of a webhook entry: the phone, or (number hidden) the chat this user id already has, or the id itself. */
async function resolveKey(db, rawPhone, userId) {
  const phone = normalizePhone(rawPhone);
  if (phone) return phone;
  if (!isUserId(userId)) return null;
  const known = await db.collection(CONVERSATIONS).where('waUserId', '==', userId).limit(1).get();
  return known.docs[0]?.id ?? userId;
}

/** Stores one received message. A message delivered twice is stored and counted once. */
async function storeInbound(db, { FieldValue, Timestamp }, message, contact) {
  const userId = message.from_user_id || contact?.user_id || null;
  const key = await resolveKey(db, message.from || contact?.wa_id, userId);
  if (!key || !message.id) return { skipped: true };
  const convRef = db.collection(CONVERSATIONS).doc(key);
  const msgRef = convRef.collection('messages').doc(safeId(message.id));
  const parsed = parseMessage(message);
  const seconds = Number(message.timestamp);
  const at = seconds > 0 ? Timestamp.fromMillis(Math.min(seconds * 1000, Date.now())) : Timestamp.now();
  const profileName = str(contact?.profile?.name, 120);

  let conv = {};
  const created = await db.runTransaction(async (tx) => {
    const [msgSnap, convSnap] = await Promise.all([tx.get(msgRef), tx.get(convRef)]);
    if (msgSnap.exists) return false;
    conv = convSnap.data() || {};
    tx.set(msgRef, {
      ...parsed,
      wamid: String(message.id),
      direction: 'in',
      timestamp: at,
      status: 'received',
      errorCode: Number(message.errors?.[0]?.code) || null,
      sentByUid: null,
      mediaPath: null,
      mimeType: parsed.mimeType ?? null,
      ...(parsed.mediaId ? { mediaStatus: 'pending' } : {}),
      replyTo: message.context?.id ? safeId(message.context.id) : null,
    });
    tx.set(
      convRef,
      {
        phone: key,
        ...(userId ? { waUserId: String(userId) } : {}),
        ...(profileName ? { waProfileName: profileName } : {}),
        // webhooks can arrive out of order: an older message never moves the chat back
        ...(at.toMillis() >= millis(conv.lastTimestamp) ? { lastMessage: previewOf(parsed), lastTimestamp: at, lastDirection: 'in' } : {}),
        ...(at.toMillis() >= millis(conv.lastInboundAt) ? { lastInboundAt: at } : {}),
        unreadCount: FieldValue.increment(1),
        ...(convSnap.exists ? {} : { ...senderFields(UNKNOWN, ''), ticketId: null }),
        ...((conv.senderRole ?? 'unknown') === 'unknown' && profileName ? { senderName: profileName } : {}),
      },
      { merge: true }
    );
    return true;
  });
  // Who is it? Asked for a new chat, then once a day while the number is unknown, to keep reads low.
  if (created && (conv.senderRole ?? 'unknown') === 'unknown' && Date.now() - millis(conv.roleCheckedAt) > ROLE_RECHECK_MS) {
    const match = await matchSender(db, key);
    await convRef.set({ ...senderFields(match, profileName || conv.senderName), roleCheckedAt: Timestamp.now(), ticketId: conv.ticketId || match.ticketId }, { merge: true });
  }
  return { key, created };
}

const STATUS_RANK = { sending: 0, unknown: 0, sent: 1, delivered: 2, read: 3 };
/** States can arrive out of order, so a message only moves forward. */
function nextStatus(current, incoming) {
  const inc = incoming === 'played' ? 'read' : incoming;
  if (inc === 'failed') return ['delivered', 'read'].includes(current) ? current : 'failed';
  if (!(inc in STATUS_RANK)) return current || 'sent';
  return (STATUS_RANK[inc] ?? 0) > (STATUS_RANK[current] ?? -1) ? inc : current;
}

async function storeStatus(db, { Timestamp }, status) {
  const key = await resolveKey(db, status.recipient_id, status.recipient_user_id);
  if (!key || !status.id) return;
  const convRef = db.collection(CONVERSATIONS).doc(key);
  const ref = convRef.collection('messages').doc(safeId(status.id));
  const err = status.errors?.[0];
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data();
    const next = nextStatus(cur?.status, String(status.status || ''));
    if (cur && next === cur.status) return;
    const patch = {
      status: next,
      ...(next === 'failed' ? { errorCode: Number(err?.code) || null, errorText: graphErrorText(Number(err?.code) || null), errorDetails: str(err?.error_data?.details || err?.title, 300) || null } : {}),
    };
    if (snap.exists) {
      tx.update(ref, patch);
      return;
    }
    // Our own message whose send got no answer: Meta returns its id here, so it takes its place in the chat now.
    const ours = /^out_[0-9a-f-]{36}$/.test(String(status.biz_opaque_callback_data || '')) ? convRef.collection('messages').doc(status.biz_opaque_callback_data) : null;
    const sent = ours ? (await tx.get(ours)).data() : null;
    if (sent) {
      tx.set(ref, { ...sent, errorText: null, wamid: String(status.id), ...patch });
      tx.delete(ours);
      return;
    }
    // Either the state overtook our own save (which fills in the rest), or it was sent from outside the platform.
    if (!(await tx.get(convRef)).exists) return;
    const at = Number(status.timestamp) > 0 ? Timestamp.fromMillis(Number(status.timestamp) * 1000) : Timestamp.now();
    tx.set(ref, { wamid: String(status.id), direction: 'out', type: 'external', text: '', mediaPath: null, mimeType: null, timestamp: at, errorCode: null, sentByUid: null, ...patch });
  });
}

let lastSeenWrite = 0;
/** Stores everything in one webhook call. Throws when a write fails, so Meta delivers it again. */
async function handleWebhook(db, fb, body, phoneNumberId) {
  if (body?.object !== 'whatsapp_business_account') return;
  if (Date.now() - lastSeenWrite > 60_000) {
    await db.collection(STATE_PATH[0]).doc(STATE_PATH[1]).set({ lastWebhookAt: fb.FieldValue.serverTimestamp() }, { merge: true });
    lastSeenWrite = Date.now();
  }
  for (const entry of Array.isArray(body.entry) ? body.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value;
      if (change?.field !== 'messages' || !value) continue;
      if (phoneNumberId && value.metadata?.phone_number_id !== phoneNumberId) continue; // another number, or Meta's sample
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        const contact = contacts.find((c) => (m.from && c.wa_id === m.from) || (m.from_user_id && c.user_id === m.from_user_id)) || contacts[0];
        await storeInbound(db, fb, m, contact);
      }
      for (const s of Array.isArray(value.statuses) ? value.statuses : []) await storeStatus(db, fb, s);
    }
  }
}

/** The token goes only to Meta's own hosts, whatever URL a response names. */
function isMetaMediaUrl(url) {
  try {
    const u = new URL(url);
    if (graphBase().startsWith('http://127.0.0.1')) return u.hostname === '127.0.0.1';
    return u.protocol === 'https:' && /(^|\.)(facebook\.com|fbsbx\.com|whatsapp\.net)$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Copies the file of a received message to our storage (Meta's own link lives for five minutes). */
async function saveMedia({ bucket, fetchImpl = fetch, token, ref, phone, message, attempts = 3, waitMs = 2000, budgetMs = 270_000 }) {
  const deadline = Date.now() + budgetMs; // inside the function's 300 s, so the outcome is always saved
  const path = `whatsapp_media/${phone}/${ref.id}`;
  for (let i = 1; ; i++) {
    try {
      const info = await graphRequest(fetchImpl, encodeURIComponent(message.mediaId), { token });
      if (!isMetaMediaUrl(info.url)) throw new Error('unexpected media host');
      const res = await fetchImpl(info.url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(Math.max(1000, Math.min(150_000, deadline - Date.now()))) });
      if (!res.ok || !res.body) throw new Error(`media download ${res.status}`);
      const mimeType = String(info.mime_type || message.mimeType || 'application/octet-stream').split(';')[0].trim();
      const inline = /^(image\/(jpeg|png|webp)|audio\/|video\/|application\/pdf$)/.test(mimeType);
      await pipeline(
        Readable.fromWeb(res.body),
        bucket.file(path).createWriteStream({ resumable: false, metadata: { contentType: mimeType, contentDisposition: inline ? 'inline' : 'attachment', cacheControl: 'private, max-age=3600' } })
      );
      await ref.update({ mediaPath: path, mimeType, mediaSize: Number(info.file_size) || null, mediaStatus: 'stored' });
      return path;
    } catch (e) {
      if (i >= attempts || deadline - Date.now() < 30_000) {
        console.error('whatsapp media failed:', e?.graphCode || e?.message || 'unknown');
        await ref.update({ mediaStatus: 'failed' });
        return null;
      }
      await new Promise((r) => setTimeout(r, waitMs * i));
    }
  }
}

// ---- templates ----------------------------------------------------------------------------------------------

/** Placeholders of a template text, in order: {{1}} or {{first_name}}. */
const placeholders = (text) => [...new Set([...String(text || '').matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi)].map((m) => m[1]))];

function describeTemplate(t) {
  const parts = Array.isArray(t.components) ? t.components : [];
  const of = (type) => parts.find((c) => String(c.type).toUpperCase() === type);
  const header = of('HEADER');
  const body = of('BODY');
  const headerIsText = !header || String(header.format || 'TEXT').toUpperCase() === 'TEXT';
  const buttons = of('BUTTONS')?.buttons || [];
  const dynamicButton = buttons.some((b) => placeholders(b.url).length || ['COPY_CODE', 'OTP', 'FLOW', 'CATALOG', 'MPM'].includes(String(b.type).toUpperCase()));
  return {
    name: String(t.name || ''),
    language: String(t.language || ''),
    category: String(t.category || ''),
    header: headerIsText ? str(header?.text, 200) : '',
    body: str(body?.text, 2000),
    footer: str(of('FOOTER')?.text, 200),
    headerParams: headerIsText ? placeholders(header?.text) : [],
    bodyParams: placeholders(body?.text),
    // media headers and buttons with variables are not offered by the inbox
    supported: Boolean(body?.text) && headerIsText && !dynamicButton,
  };
}

let templateCache = { at: 0, items: [] };
async function approvedTemplates(fetchImpl, token, { fresh = false } = {}) {
  if (!fresh && Date.now() - templateCache.at < 5 * 60_000) return templateCache.items;
  const data = await graphRequest(fetchImpl, `${WABA_ID}/message_templates?status=APPROVED&fields=name,language,category,status,components&limit=200`, { token });
  const items = (data.data || []).filter((t) => !t.status || String(t.status).toUpperCase() === 'APPROVED').map(describeTemplate);
  templateCache = { at: Date.now(), items };
  return items;
}

/** Fills a template: the payload for Meta and the text the customer will read. */
function buildTemplate(t, params) {
  const values = (Array.isArray(params) ? params : []).map((p) => String(p ?? '').replace(/\s+/g, ' ').trim());
  const keys = [...t.headerParams.map((k) => ['header', k]), ...t.bodyParams.map((k) => ['body', k])];
  if (values.length !== keys.length || values.some((v) => !v || v.length > 1000)) {
    throw new WhatsappError('invalid-argument', keys.length ? `القالب ده محتاج ${keys.length} من المتغيرات، ولازم تتكتب كلها.` : 'القالب ده مفيهوش متغيرات.');
  }
  const components = [];
  const text = { header: t.header, body: t.body };
  for (const part of ['header', 'body']) {
    const list = keys.map(([p, k], i) => ({ p, k, v: values[i] })).filter((x) => x.p === part);
    if (!list.length) continue;
    components.push({ type: part, parameters: list.map(({ k, v }) => ({ type: 'text', ...(/^\d+$/.test(k) ? {} : { parameter_name: k }), text: v })) });
    text[part] = text[part].replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_, k) => list.find((x) => x.k === k)?.v ?? '');
  }
  return {
    payload: { name: t.name, language: { code: t.language }, ...(components.length ? { components } : {}) },
    text: [text.header, text.body, t.footer].filter(Boolean).join('\n\n'),
  };
}

// ---- sending ------------------------------------------------------------------------------------------------

const isWindowOpen = (conv, now = Date.now()) => now - millis(conv?.lastInboundAt) < WINDOW_MS;

/**
 * Sends a text (within 24 hours of the customer's last message) or an approved template.
 * The caller has been authorised. The message is saved as "sending" first; once Meta accepts it, it moves to its
 * wamid so that delivery states find it.
 */
async function sendMessage(db, { Timestamp }, { data, uid, token, phoneNumberId, fetchImpl = fetch }) {
  const key = conversationKey(data?.phone);
  if (!key) throw new WhatsappError('invalid-argument', 'رقم الهاتف غير صحيح.');
  const body = typeof data?.text === 'string' ? data.text.trim() : '';
  const templateName = typeof data?.templateName === 'string' ? data.templateName.trim() : '';
  if (!templateName && !body) throw new WhatsappError('invalid-argument', 'اكتب الرسالة الأول.');
  if (body.length > MAX_TEXT) throw new WhatsappError('invalid-argument', `الرسالة أطول من ${MAX_TEXT} حرف.`);
  if (!token || !phoneNumberId) throw new WhatsappError('failed-precondition', 'إعدادات واتساب على السيرفر لسه ناقصة (WHATSAPP_TOKEN أو WHATSAPP_PHONE_NUMBER_ID).');

  const convRef = db.collection(CONVERSATIONS).doc(key);
  const conv = (await convRef.get()).data();
  if (!templateName && !isWindowOpen(conv)) {
    throw new WhatsappError('failed-precondition', 'فات أكتر من 24 ساعة على آخر رسالة من العميل، فمينفعش تبعت نص حر. اختار قالب معتمد.');
  }

  let content;
  let text = body;
  if (templateName) {
    const language = String(data?.language || '');
    const t = (await approvedTemplates(fetchImpl, token)).find((x) => x.name === templateName && x.language === language);
    if (!t) throw new WhatsappError('failed-precondition', 'القالب ده مش موجود ضمن القوالب المعتمدة باللغة المختارة.');
    if (!t.supported) throw new WhatsappError('failed-precondition', 'القالب ده فيه صورة أو زرار متغير، وإرساله من هنا غير مدعوم.');
    const built = buildTemplate(t, data?.params);
    content = { type: 'template', template: built.payload };
    text = built.text;
  } else {
    content = { type: 'text', text: { body, preview_url: true } };
  }

  let ticketId = null;
  if (typeof data?.ticketId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(data.ticketId)) {
    if ((await db.collection('support_tickets').doc(data.ticketId).get()).exists) ticketId = data.ticketId;
  }
  const match = conv ? null : await matchSender(db, key);
  const now = Timestamp.now();
  const type = content.type;
  const tempRef = convRef.collection('messages').doc(`out_${crypto.randomUUID()}`);
  const message = {
    direction: 'out',
    type,
    text,
    templateName: templateName || null,
    mediaPath: null,
    mimeType: null,
    timestamp: now,
    status: 'sending',
    errorCode: null,
    sentByUid: uid,
  };
  const first = db.batch();
  first.set(tempRef, message);
  first.set(
    convRef,
    {
      phone: key,
      lastMessage: previewOf({ type, text }),
      lastTimestamp: now,
      lastDirection: 'out',
      ...(conv ? {} : { lastInboundAt: null, unreadCount: 0, ...senderFields(match, ''), roleCheckedAt: now, ticketId: match.ticketId }),
      ...(ticketId ? { ticketId } : {}),
    },
    { merge: true }
  );
  await first.commit();

  let wamid;
  try {
    const res = await graphRequest(fetchImpl, `${phoneNumberId}/messages`, {
      token,
      method: 'POST',
      body: { messaging_product: 'whatsapp', recipient_type: 'individual', ...(isUserId(key) ? { recipient: key } : { to: `+${key}` }), biz_opaque_callback_data: tempRef.id, ...content },
    });
    wamid = res.messages?.[0]?.id;
    if (!wamid) throw new WhatsappError('internal', 'واتساب ماردّش برقم للرسالة.');
  } catch (e) {
    // no answer is not a refusal: the delivery state settles it (storeStatus)
    const status = e.code === 'unavailable' || e.code === 'internal' ? 'unknown' : 'failed';
    await tempRef.update({ status, errorCode: e.graphCode ?? null, errorText: e.message }).catch((err) => {
      if (err?.code !== 5) throw err; // not found: the delivery state came first and already moved it
    });
    throw e;
  }
  const finalRef = convRef.collection('messages').doc(safeId(wamid));
  await db.runTransaction(async (tx) => {
    const early = (await tx.get(finalRef)).data(); // a delivery state that came in before this save
    tx.set(finalRef, {
      ...message,
      wamid,
      status: nextStatus(early?.status, 'sent'),
      ...(early?.status === 'failed' ? { status: 'failed', errorCode: early.errorCode ?? null, errorText: early.errorText ?? null, errorDetails: early.errorDetails ?? null } : {}),
    });
    tx.delete(tempRef);
  });
  return { messageId: finalRef.id };
}

// ---- status page and file access ----------------------------------------------------------------------------

/** What "إعدادات واتساب" shows. Meta being unreachable or a missing token never hides the rest. */
async function readStatus(db, { token, phoneNumberId, fetchImpl = fetch, fresh = false }) {
  const configured = Boolean(token && phoneNumberId);
  const missing = 'التوكن أو رقم الهاتف لسه متحطوش في Secret Manager.';
  const attempt = async (fn) => {
    if (!configured) return { error: missing };
    try {
      return { value: await fn() };
    } catch (e) {
      return { error: e instanceof WhatsappError ? e.message : 'تعذر الاتصال بواتساب.' };
    }
  };
  const [state, number, templates] = await Promise.all([
    db.collection(STATE_PATH[0]).doc(STATE_PATH[1]).get().then((s) => s.data() || {}),
    attempt(() => graphRequest(fetchImpl, `${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`, { token })),
    attempt(() => approvedTemplates(fetchImpl, token, { fresh })),
  ]);
  return {
    graphVersion: GRAPH_API_VERSION,
    phone: number.value?.display_phone_number || null,
    displayName: number.value?.verified_name || null,
    quality: number.value?.quality_rating || null,
    phoneError: number.error || null,
    webhookVerifiedAt: millis(state.verifiedAt) || null,
    lastWebhookAt: millis(state.lastWebhookAt) || null,
    templates: templates.value || [],
    templatesError: templates.error || null,
  };
}

const markVerified = (db, { FieldValue }) => db.collection(STATE_PATH[0]).doc(STATE_PATH[1]).set({ verifiedAt: FieldValue.serverTimestamp() }, { merge: true });

/**
 * storage.rules cannot read our named Firestore database, so the right to open whatsapp_media travels in the
 * sign-in token as `waInbox` (the same way assistants' file permissions do). Other claims are kept.
 */
async function applyInboxClaim(auth, uid, allowed) {
  let user;
  try {
    user = await auth.getUser(uid);
  } catch (e) {
    if (e?.code === 'auth/user-not-found') return false;
    throw e;
  }
  const { waInbox, ...other } = user.customClaims || {};
  if (Boolean(waInbox) === allowed) return false;
  await auth.setCustomUserClaims(uid, allowed ? { ...other, waInbox: true } : other);
  return true;
}

module.exports = {
  GRAPH_API_VERSION, SEND_PERMISSION, WhatsappError, normalizePhone, conversationKey, phoneVariants, safeId, verifyChallenge, signBody,
  verifySignature, graphErrorText, matchSender, parseMessage, previewOf, storeInbound, nextStatus, storeStatus, handleWebhook,
  isMetaMediaUrl, saveMedia, describeTemplate, buildTemplate, isWindowOpen, sendMessage, readStatus, markVerified, applyInboxClaim,
};

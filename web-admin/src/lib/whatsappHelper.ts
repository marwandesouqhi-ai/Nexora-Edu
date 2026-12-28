import type { SupportTicket } from '../types/models';
import { withTitle } from './utils';

/** Fixed popup window name so WhatsApp Web QR is scanned once and reused for every chat. */
export const WHATSAPP_WINDOW_NAME = 'nexora_whatsapp_window';
export const WHATSAPP_WEB_URL = 'https://web.whatsapp.com/';

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Normalizes an Egyptian phone number to international WhatsApp format: `201xxxxxxxxx`.
 * Accepts Arabic/Persian digits, spaces, dashes, `+20`, `0020`, leading `0`, or bare `1xxxxxxxxx`.
 * Returns `null` when empty or invalid.
 */
export function formatEgyptianWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw
    .replace(/[٠-٩]/g, (c) => String(AR_DIGITS.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String(FA_DIGITS.indexOf(c)))
    .replace(/\D/g, '');

  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Egyptian mobile numbers: 010, 011, 012, 015
  if (/^01[0125]\d{8}$/.test(digits)) return `2${digits}`;
  if (/^1[0125]\d{8}$/.test(digits)) return `20${digits}`;
  if (/^2001[0125]\d{8}$/.test(digits)) return `20${digits.slice(3)}`;
  if (/^201[0125]\d{8}$/.test(digits)) return digits;

  // Fallback for other valid international numbers (11–15 digits)
  if (/^[1-9]\d{10,14}$/.test(digits)) return digits;
  return null;
}

/** Formats a clean phone for human display (e.g. `+20 101 234 5678`). */
export function displayWhatsAppPhone(raw: string | null | undefined): string {
  const formatted = formatEgyptianWhatsAppPhone(raw);
  if (!formatted) return (raw || '').trim();
  if (/^201[0125]\d{8}$/.test(formatted)) {
    return `+20 ${formatted.slice(2, 5)} ${formatted.slice(5, 8)} ${formatted.slice(8)}`;
  }
  return `+${formatted}`;
}

/** Builds a `https://wa.me/{phone}?text={encodedMessage}` URL, or `null` if phone is invalid. */
export function buildWhatsAppUrl(rawPhone: string | null | undefined, message?: string): string | null {
  const phone = formatEgyptianWhatsAppPhone(rawPhone);
  if (!phone) return null;
  const text = (message || '').trim();
  return text
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${phone}`;
}

/** Opens a URL in the single reusable WhatsApp popup window (`nexora_whatsapp_window`). */
export function openWhatsAppWindow(url: string = WHATSAPP_WEB_URL): Window | null {
  const width = 1100;
  const height = 760;
  const left = Math.max(0, Math.round((window.screen.width - width) / 2));
  const top = Math.max(0, Math.round((window.screen.height - height) / 2));
  const features = `popup=yes,width=${width},height=${height},left=${left},top=${top},noopener=no,noreferrer=no,resizable=yes,scrollbars=yes`;
  const win = window.open(url, WHATSAPP_WINDOW_NAME, features);
  if (win) {
    try {
      win.focus();
    } catch {
      // cross-origin focus errors can be ignored
    }
  }
  return win;
}

/** Opens a chat in the reusable WhatsApp popup window for the given phone and message. */
export function openWhatsAppChat(rawPhone: string | null | undefined, message?: string): boolean {
  const url = buildWhatsAppUrl(rawPhone, message);
  if (!url) return false;
  openWhatsAppWindow(url);
  return true;
}

/** Determines whether a ticket belongs to a student or a teacher. */
export function getTicketSenderRole(ticket: SupportTicket): 'student' | 'teacher' {
  if (ticket.senderRole === 'student') return 'student';
  if (ticket.senderRole === 'teacher') return 'teacher';
  if (ticket.reporterRole === 'STUDENT' || ticket.reporterRole === 'GUARDIAN') return 'student';
  return 'teacher';
}

/** Short human-readable ticket ID (first 8 uppercase chars). */
export function shortTicketId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

/** Builds a tailored default WhatsApp message for a support ticket. */
export function buildTicketWhatsAppMessage(
  ticket: SupportTicket,
  options?: { forParent?: boolean }
): string {
  const senderName = (ticket.senderName || ticket.reporterName || 'عميلنا العزيز').trim();
  const ticketRef = shortTicketId(ticket.id);
  const title = ticket.subject.trim();
  const role = getTicketSenderRole(ticket);

  if (options?.forParent) {
    return `أهلاً ولي أمر الطالب ${senderName}، نتواصل معكم من فريق دعم Nexora Edu بخصوص طلب الدعم الفني رقم #${ticketRef} (${title}).`;
  }

  if (role === 'student') {
    return `أهلاً ${senderName}، بخصوص طلب الدعم الفني رقم #${ticketRef} (${title})، `;
  }

  return `أهلاً ${withTitle(senderName)}، نتواصل معكم من فريق دعم Nexora Edu بخصوص التذكرة رقم #${ticketRef} (${title}).`;
}

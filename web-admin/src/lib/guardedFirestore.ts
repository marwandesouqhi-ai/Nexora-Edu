import {
  deleteDoc as fbDeleteDoc,
  setDoc as fbSetDoc,
  updateDoc as fbUpdateDoc,
  writeBatch as fbWriteBatch,
} from 'firebase/firestore';

/**
 * Owner inspection of a teacher workspace is read-only: writes made there carry no audit trail.
 * firestoreApi and portalApi take their write functions from here.
 */
let readOnly = false;

export function setInspectionReadOnly(value: boolean): void {
  readOnly = value;
}

export function isInspectionReadOnly(): boolean {
  return readOnly;
}

/** Call before side effects that are not Firestore writes (e.g. creating an Auth account). */
export function assertInspectionWritable(): void {
  assertWritable();
}

function assertWritable(): void {
  if (!readOnly) return;
  const message = 'وضع المعاينة للقراءة فقط: لم يتم حفظ أي تغيير.';
  window.alert(message);
  throw new Error(message);
}

export const setDoc = ((...args: unknown[]) => {
  assertWritable();
  return (fbSetDoc as (...a: unknown[]) => Promise<void>)(...args);
}) as typeof fbSetDoc;

export const updateDoc = ((...args: unknown[]) => {
  assertWritable();
  return (fbUpdateDoc as (...a: unknown[]) => Promise<void>)(...args);
}) as typeof fbUpdateDoc;

export const deleteDoc = ((...args: unknown[]) => {
  assertWritable();
  return (fbDeleteDoc as (...a: unknown[]) => Promise<void>)(...args);
}) as typeof fbDeleteDoc;

export const writeBatch = ((...args: Parameters<typeof fbWriteBatch>) => {
  assertWritable();
  return fbWriteBatch(...args);
}) as typeof fbWriteBatch;

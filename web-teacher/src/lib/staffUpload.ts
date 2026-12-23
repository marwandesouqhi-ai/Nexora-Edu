import { httpsCallable } from 'firebase/functions';
import { uploadBytes, type StorageReference, type UploadMetadata } from 'firebase/storage';
import { auth, functions } from './firebase';

/**
 * uploadBytes for a teacher's folder. An assistant's file permission lives in their sign-in token, so a token issued
 * before the permission was granted is refused: refresh it once and retry. Costs nothing when the upload is accepted.
 */
export async function uploadToWorkspace(ref: StorageReference, file: Blob, metadata: UploadMetadata) {
  try {
    return await uploadBytes(ref, file, metadata);
  } catch (e) {
    const user = auth.currentUser;
    const ownFolder = Boolean(user && ref.fullPath.split('/')[1] === user.uid);
    if ((e as { code?: string })?.code !== 'storage/unauthorized' || !user || ownFolder) throw e;
    await httpsCallable(functions, 'refreshStaffClaims')();
    await user.getIdToken(true);
    return uploadBytes(ref, file, metadata);
  }
}

import type { UploadedImage } from '@/types/api';
import { API_BASE_URL, ApiError, getAccessToken, markSessionExpired, refreshSession } from './api';

export interface UploadHandle<T = UploadedImage> {
  promise: Promise<T>;
  abort: () => void;
}

function uploadErrorMessage(status: number, responseText: string): string {
  try {
    const body = JSON.parse(responseText) as { message?: unknown };
    if (typeof body.message === 'string' && body.message) return body.message;
    if (Array.isArray(body.message)) return body.message.map(String).join(' ');
  } catch {
    // Use the fallback below.
  }
  if (status === 413) return 'Each photo must be 8 MB or smaller.';
  if (status === 403) return 'Your account cannot upload photos.';
  return 'That photo could not be uploaded. Please try again.';
}

/**
 * Uploads one file with XMLHttpRequest so callers can show real upload
 * progress. The access token stays in memory and is refreshed once on a 401.
 */
export function uploadFileWithProgress<T>(
  path: string,
  file: File,
  onProgress: (percent: number) => void,
): UploadHandle<T> {
  const xhr = new XMLHttpRequest();
  let aborted = false;
  let retried = false;

  const promise = new Promise<T>((resolve, reject) => {
    const send = () => {
      if (aborted) return;
      const form = new FormData();
      form.append('file', file, file.name);
      xhr.open('POST', `${API_BASE_URL}${path}`);
      xhr.setRequestHeader('Accept', 'application/json');
      const token = getAccessToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
        }
      };
      xhr.onload = () => {
        if (aborted) return;
        if (xhr.status === 401 && !retried) {
          retried = true;
          void refreshSession().then((payload) => {
            if (payload) {
              send();
            } else {
              markSessionExpired();
              reject(new ApiError(401, 'Your session has ended. Please sign in again.'));
            }
          });
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const uploaded = JSON.parse(xhr.responseText) as T;
            onProgress(100);
            resolve(uploaded);
          } catch {
            reject(new ApiError(500, 'The upload response could not be read. Please try again.'));
          }
          return;
        }
        reject(new ApiError(xhr.status, uploadErrorMessage(xhr.status, xhr.responseText)));
      };
      xhr.onerror = () => {
        if (!aborted) reject(new ApiError(0, 'The photo upload was interrupted. Check your connection and try again.'));
      };
      xhr.onabort = () => {
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };
      xhr.send(form);
    };
    send();
  });

  return {
    promise,
    abort: () => {
      aborted = true;
      if (xhr.readyState !== XMLHttpRequest.DONE) xhr.abort();
    },
  };
}

/** Uploads one pending journal photo. */
export function uploadImageWithProgress(
  file: File,
  onProgress: (percent: number) => void,
): UploadHandle<UploadedImage> {
  return uploadFileWithProgress<UploadedImage>('/uploads/images', file, onProgress);
}

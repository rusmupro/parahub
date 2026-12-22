/** Minimal API client with structured errors. */

export class ApiError extends Error {
  constructor(status, code, message, payload) {
    super(message || code || `HTTP ${status}`);
    this.status = status;
    this.code = code;
    this.payload = payload || {};
  }

  get isSubscription() {
    return this.status === 402 || this.code === 'subscription_required';
  }

  get isAuth() {
    return this.status === 401;
  }
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const init = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'network', 'Нет связи с сервером');
  }
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!response.ok) {
    throw new ApiError(response.status, data.error, data.message, data);
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  delete: (path) => request(path, { method: 'DELETE' }),
};

/** Sends a just-recorded camera clip. PARAHUB accepts only WebM from MediaRecorder. */
export function uploadVideo(file, { durationSec = 0, caption = '', onProgress = null } = {}) {
  const params = new URLSearchParams({
    duration: String(Math.round(durationSec * 10) / 10),
    caption,
  });
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/me/video?${params}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'video/webm');
    // soft attestation: the server rejects anything that is not a camera capture
    xhr.setRequestHeader('X-PARAHUB-Source', 'camera');
    const report = (percent) => {
      if (typeof onProgress === 'function') onProgress(Math.max(0, Math.min(100, Math.round(percent))));
    };
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total) report((event.loaded / event.total) * 100);
    };
    xhr.upload.onload = () => report(100);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = { message: xhr.responseText };
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        report(100);
        resolve(data);
      } else {
        reject(new ApiError(xhr.status, data.error, data.message, data));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'network', 'Нет связи с сервером'));
    xhr.onabort = () => reject(new ApiError(0, 'upload_aborted', 'Загрузка отменена'));
    report(0);
    xhr.send(file);
  });
}

/** Sends a voice note or video circle recorded in the chat with MediaRecorder. */
export async function uploadChatMedia(conversationId, blob, { kind = 'voice', durationSec = 0 } = {}) {
  const params = new URLSearchParams({
    kind,
    duration: String(Math.round(durationSec * 10) / 10),
  });
  const fallbackType = kind === 'voice' ? 'audio/webm' : 'video/webm';
  const response = await fetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages/media?${params}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || fallbackType,
        'X-PARAHUB-Source': kind === 'voice' ? 'chat-voice' : 'chat-circle',
      },
      body: blob,
      credentials: 'same-origin',
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, data.error, data.message, data);
  }
  return data;
}

export async function getVideoDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    video.src = url;
  });
}

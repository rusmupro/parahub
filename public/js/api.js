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

/** Streams a recorded/picked video file to the server as a raw body. */
/** Sends a just-recorded camera clip. PARAHUB accepts only WebM from MediaRecorder. */
export async function uploadVideo(file, { durationSec = 0, caption = '' } = {}) {
  const params = new URLSearchParams({
    duration: String(Math.round(durationSec * 10) / 10),
    caption,
  });
  const response = await fetch(`/api/me/video?${params}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'video/webm',
      // soft attestation: the server rejects anything that is not a camera capture
      'X-PARAHUB-Source': 'camera',
    },
    body: file,
    credentials: 'same-origin',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, data.error, data.message, data);
  }
  return data;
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

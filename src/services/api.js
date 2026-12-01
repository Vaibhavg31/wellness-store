const API_BASE = import.meta.env.VITE_API_URL || '';

/** Called on 401 when a token was sent, keeps UI in sync with expired sessions. */
let onUnauthorized = null;

export function setUnauthorizedHandler(handler) {
    onUnauthorized = handler;
}

class ApiError extends Error {
    status;
    code;
    email;
    constructor(message, status, extra = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = extra.code;
        this.email = extra.email;
        this.order = extra.order; // e.g. the order as it now stands, sent with a 409 from the payment routes
        this.usedIn = extra.usedIn; // where a media file is still shown (409 from DELETE /media/:id)
        this.quote = extra.quote; // the bag re-priced, sent with the 409 when a price changed before an order was placed
    }
}

// Developers get the "start the server" hint; shoppers on the live site get plain words.
const OFFLINE_MESSAGE = import.meta.env.DEV
    ? 'Cannot reach the API server. Stop the app and run: npm run dev'
    : 'We could not connect. Please check your internet connection and try again.';
const GATEWAY_MESSAGE = import.meta.env.DEV
    ? 'API server is not running. Stop the app (Ctrl+C) and run: npm run dev'
    : 'Something went wrong on our side. Please try again in a moment.';

/**
 * In-flight GET requests keyed by `${path}::${token}`, so simultaneous callers
 * (e.g. multiple components fetching /api/categories on the same page load)
 * share one network request instead of each firing their own.
 */
const inFlightGets = new Map();

async function doFetch(path, options, token) {
    const headers = {
        'Content-Type': 'application/json',
        ...options.headers,
    };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    let res;
    try {
        res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    } catch {
        throw new ApiError(OFFLINE_MESSAGE, 0);
    }
    if (!res.ok) {
        const body = await res.json().catch(() => ({ error: res.statusText }));
        const message = body.error || res.statusText || 'Request failed';
        if (res.status === 401 && token && onUnauthorized) {
            onUnauthorized();
        }
        const isGenericGatewayError =
            (res.status === 502 || message === 'Bad Gateway')
            && (!body.error || body.error === 'Bad Gateway' || body.error === res.statusText);
        if (isGenericGatewayError) {
            throw new ApiError(GATEWAY_MESSAGE, 502);
        }
        throw new ApiError(message, res.status, body);
    }
    return res.json();
}

async function request(path, options = {}, token) {
    const isGet = !options.method || options.method === 'GET';
    if (!isGet) {
        return doFetch(path, options, token);
    }

    const key = `${path}::${token || ''}`;
    const pending = inFlightGets.get(key);
    if (pending) return pending;

    const promise = doFetch(path, options, token).finally(() => {
        inFlightGets.delete(key);
    });
    inFlightGets.set(key, promise);
    return promise;
}

async function download(path, token, filename) {
    const headers = {};
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    let res;
    try {
        res = await fetch(`${API_BASE}${path}`, { headers });
    } catch {
        throw new ApiError(OFFLINE_MESSAGE, 0);
    }
    if (!res.ok) {
        const body = await res.json().catch(() => ({ error: res.statusText }));
        if (res.status === 401 && token && onUnauthorized) {
            onUnauthorized();
        }
        throw new ApiError(body.error || res.statusText || 'Download failed', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

export const api = {
    get: (path, token) => request(path, {}, token),
    post: (path, body, token) => request(path, { method: 'POST', body: JSON.stringify(body) }, token),
    put: (path, body, token) => request(path, { method: 'PUT', body: JSON.stringify(body) }, token),
    delete: (path, token) => request(path, { method: 'DELETE' }, token),
    download,
    upload: async (files, token) => {
        const formData = new FormData();
        files.forEach((f) => formData.append('images', f));
        let res;
        try {
            res = await fetch(`${API_BASE}/api/upload/multiple`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: formData,
            });
        } catch {
            throw new ApiError(OFFLINE_MESSAGE, 0);
        }
        if (!res.ok) {
            const body = await res.json().catch(() => ({ error: res.statusText }));
            if (res.status === 401 && token && onUnauthorized) {
                onUnauthorized();
            }
            throw new ApiError(body.error || 'Upload failed', res.status);
        }
        const data = await res.json();
        return data.urls;
    },
    /** Customer-facing photo-review uploader, same shape as upload() above,
     *  but a different endpoint (Auth::requireCustomer, not requireAdmin)
     *  with tighter server-side count/size limits since this accepts input
     *  from any signed-in shopper, not just the back office. */
    uploadReviewImages: async (files, token) => {
        const formData = new FormData();
        files.forEach((f) => formData.append('images', f));
        let res;
        try {
            res = await fetch(`${API_BASE}/api/upload/review-images`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: formData,
            });
        } catch {
            throw new ApiError(OFFLINE_MESSAGE, 0);
        }
        if (!res.ok) {
            const body = await res.json().catch(() => ({ error: res.statusText }));
            if (res.status === 401 && token && onUnauthorized) {
                onUnauthorized();
            }
            throw new ApiError(body.error || 'Photo upload failed', res.status);
        }
        const data = await res.json();
        return data.urls;
    },
    uploadVideo: async (file, token) => {
        const formData = new FormData();
        formData.append('video', file);
        let res;
        try {
            res = await fetch(`${API_BASE}/api/upload/video`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: formData,
            });
        } catch {
            throw new ApiError(OFFLINE_MESSAGE, 0);
        }
        if (!res.ok) {
            const body = await res.json().catch(() => ({ error: res.statusText }));
            if (res.status === 401 && token && onUnauthorized) {
                onUnauthorized();
            }
            throw new ApiError(body.error || 'Video upload failed', res.status);
        }
        const data = await res.json();
        return data.url;
    },
};

/**
 * Resolves an image path to a URL. Pass `width` (how wide the picture is shown, roughly) to get a right-sized copy: the
 * bundled product pictures come in 240 and 600 pixel copies, and the Unsplash CDN resizes on request. Other pictures
 * are returned unchanged.
 */
export function imageUrl(path, width) {
    if (!path) return '';
    const bundled = width && /^\/catalog\/products\/[a-z0-9]+-\d\.webp$/.test(path);
    if (bundled && width <= 600) return path.replace(/\.webp$/, width <= 240 ? '-240.webp' : '-600.webp');
    // Bundled artwork (public/catalog, public/brand) is served by the storefront itself, not by the API host.
    if (path.startsWith('/catalog/') || path.startsWith('/brand/')) return path;
    if (path.startsWith('http')) {
        if (width && path.includes('images.unsplash.com')) {
            const url = new URL(path);
            url.searchParams.set('w', String(width));
            url.searchParams.set('q', '75');
            url.searchParams.set('auto', 'format');
            return url.toString();
        }
        return path;
    }
    return `${API_BASE}${path}`;
}

export { ApiError };

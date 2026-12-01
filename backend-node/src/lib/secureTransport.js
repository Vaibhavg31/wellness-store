/**
 * The shop's own address is served over HTTPS only. The HTTPS proxy in front of this process says so in
 * X-Forwarded-Proto; a request that came in on plain port 80 has no such header and is sent to the https:// address.
 *
 * Only the name in FRONTEND_URL (and its www form) is redirected: those have a certificate. The container health check,
 * the server's bare IP address and local runs are left alone. The browser is told to stick to HTTPS for a day, a short
 * time on purpose so a certificate problem cannot lock visitors out for long.
 */
export const HSTS = 'max-age=86400';

export function secureHosts(frontendUrl = process.env.FRONTEND_URL) {
    try {
        const url = new URL(String(frontendUrl || '').trim());
        if (url.protocol !== 'https:') return new Set();
        const bare = url.hostname.replace(/^www\./, '');
        return new Set([bare, `www.${bare}`]);
    } catch {
        return new Set();
    }
}

export function httpsOnly(hosts = secureHosts()) {
    return (req, res, next) => {
        const host = String(req.headers.host || '').split(':')[0].toLowerCase();
        if (!hosts.has(host) || req.path === '/healthz') return next();
        const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
        if (proto !== 'https') return res.redirect(308, `https://${host}${req.originalUrl.startsWith('/') ? req.originalUrl : '/'}`);
        res.set('Strict-Transport-Security', HSTS);
        return next();
    };
}

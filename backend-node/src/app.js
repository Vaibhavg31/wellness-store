import express from 'express';
import compression from 'compression';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { corsMiddleware } from './lib/cors.js';
import { httpsOnly } from './lib/secureTransport.js';
import { sendError } from './lib/response.js';
import { requireAdmin } from './lib/auth.js';
import { uploadsDirPath } from './lib/db.js';
import { healthProfile } from './lib/appConfig.js';
import { isAuthEmailEnabled } from './services/emailService.js';
import { otpStatus } from './lib/otpConfig.js';
import { serverOutboundIp } from './lib/otpLogger.js';

import categoryRoutes from './routes/categoryRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import bannerRoutes from './routes/bannerRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import feedbackRoutes from './routes/feedbackRoutes.js';
import newsletterRoutes from './routes/newsletterRoutes.js';
import mediaRoutes from './routes/mediaRoutes.js';
import productRoutes from './routes/productRoutes.js';
import couponRoutes from './routes/couponRoutes.js';
import spinRoutes from './routes/spinRoutes.js';
import offerRoutes from './routes/offerRoutes.js';
import offerPageRoutes from './routes/offerPageRoutes.js';
import clubRoutes from './routes/clubRoutes.js';
import adminAccessRoutes from './routes/adminAccessRoutes.js';
import bundleRoutes from './routes/bundleRoutes.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import purchaseRoutes from './routes/purchaseRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import analyticsRoutes from './routes/analyticsRoutes.js';
import seoRoutes from './routes/seoRoutes.js';
import { SettingsRepository } from './repositories/settingsRepository.js';
import { BannerRepository } from './repositories/bannerRepository.js';

export function createApp() {
    const app = express();
    // Do not announce the framework, and send the basic browser protections on every response (the page itself is served by this
    // same process in production): no content-type guessing, no framing by other sites, and no full referrer to other sites.
    app.disable('x-powered-by');
    app.use((req, res, next) => {
        res.set('X-Content-Type-Options', 'nosniff');
        res.set('X-Frame-Options', 'SAMEORIGIN');
        res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        // Kept to rules that cannot break a payment or sign-in window: no framing, no plug-ins, no rewritten base address.
        res.set('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
        next();
    });
    app.use(httpsOnly());
    // The HTTPS proxy sits in front of this process on a private address. Trusting only private addresses means req.ip is
    // the visitor's real address, so per-visitor limits (spins, logins, offers) count each person on their own instead of
    // lumping everyone behind the proxy together, and a visitor on the open internet cannot fake it with a header.
    app.set('trust proxy', 'loopback, linklocal, uniquelocal');

    app.use(compression());
    app.use(corsMiddleware);

    // Raw body needed for Razorpay webhook signature verification, captured
    // before JSON parsing via express.json's verify hook, same bytes PHP's
    // file_get_contents('php://input') saw.
    app.use(express.json({
        limit: '2mb',
        verify: (req, _res, buf) => { req.rawBody = buf; },
    }));

    // Static uploads, mirrors start.php's /uploads/* handling (content-addressed filenames, cache forever).
    app.use('/uploads', (req, res) => {
        const filePath = path.join(uploadsDirPath(), decodeURIComponent(req.path));
        if (!filePath.startsWith(uploadsDirPath() + path.sep)) return res.status(404).end(); // inside the folder itself, not a neighbour whose name starts the same
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return res.status(404).end();
        res.set('Cache-Control', 'public, max-age=31536000, immutable');
        res.sendFile(filePath);
    });

    // Lightweight liveness probe for the container health check (no outbound calls, unlike /api/health).
    app.get('/healthz', (req, res) => res.type('text').send('ok'));

    // ── Health check ──────────────────────────────────────────────────────
    app.get('/api/health', async (req, res) => {
        // Outside development the detail (server address, OTP provider set-up) is for signed-in admins only; anyone else gets "ok".
        let detailed = (process.env.APP_ENV || '') === 'development';
        if (!detailed) { try { requireAdmin(req); detailed = true; } catch { /* anonymous caller */ } }
        if (!detailed) return res.json({ status: 'ok', timestamp: new Date().toISOString() });
        const outboundIp = await serverOutboundIp();
        res.json({
            status: 'ok',
            timestamp: new Date().toISOString(),
            email: {
                provider: 'brevo',
                configured: await isAuthEmailEnabled(),
                verification: process.env.SKIP_EMAIL_VERIFY === 'true' ? 'skipped (SKIP_EMAIL_VERIFY)' : 'required',
                hint: (await isAuthEmailEnabled())
                    ? 'Brevo is ready: sign-up, forgot password, and order emails use the REST API.'
                    : 'Set BREVO_API_KEY and BREVO_SENDER_EMAIL in config.json.',
            },
            profile: await healthProfile(),
            otp: {
                ...(await otpStatus()),
                delivery: 'server (SendOTP API: checkout send/verify/resend; logs in MSG91 → SendOTP)',
                serverOutboundIp: outboundIp,
                whitelistHint: outboundIp
                    ? `Add ${outboundIp} in MSG91 → Authkey → IP Security (required for send, verify, and retry).`
                    : 'Could not detect outbound IP. Check MSG91 Failed Logs for the IP to whitelist.',
            },
        });
    });

    app.use('/api', categoryRoutes);
    app.use('/api', settingsRoutes);
    app.use('/api', bannerRoutes);
    app.use('/api', reviewRoutes);
    app.use('/api', feedbackRoutes);
    app.use('/api', newsletterRoutes);
    app.use('/api', mediaRoutes);
    app.use('/api', productRoutes);
    app.use('/api', couponRoutes);
    app.use('/api', spinRoutes);
    app.use('/api', offerRoutes);
    app.use('/api', offerPageRoutes);
    app.use('/api', clubRoutes);
    app.use('/api', adminAccessRoutes);
    app.use('/api', bundleRoutes);
    app.use('/api', authRoutes);
    app.use('/api', userRoutes);
    app.use('/api', orderRoutes);
    app.use('/api', purchaseRoutes);
    app.use('/api', reportRoutes);
    app.use('/api', uploadRoutes);
    app.use('/api', analyticsRoutes);
    // sitemap.xml and robots.txt from the live catalogue (before the static files, so the built robots.txt is not used).
    app.use(seoRoutes);

    // Production image: the same process serves the built storefront (Vite's dist/), so one container is the
    // whole site. Pre-rendered SEO pages (dist/<route>/index.html) win; anything else falls back to the SPA shell.
    // In local dev there's no dist/ next to the repo root's backend, so this stays off and Vite serves the UI.
    const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
    if (fs.existsSync(path.join(distDir, 'index.html'))) {
        const shell = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
        // The home page's biggest picture (the first slide of the banner slider when that section comes first) was only
        // requested after all the scripts had run and the banner list had arrived. A preload hint in the HTML starts it at
        // once (the phone artwork on phones). Rebuilt at most once a minute.
        let homeHints = { at: 0, html: '' };
        const homeLcpHints = async () => {
            if (Date.now() - homeHints.at < 60_000) return homeHints.html;
            let html = '';
            try {
                const settings = await new SettingsRepository().get();
                const first = Object.entries(settings.sections || {}).find(([, on]) => on !== false)?.[0];
                if (first === 'bannerSlider') {
                    const [slide] = await new BannerRepository().getPublished('slider');
                    const own = (p) => typeof p === 'string' && /^\/[\w./-]+$/.test(p);
                    if (slide && own(slide.image)) {
                        html = own(slide.mobileImage)
                            ? `<link rel="preload" as="image" href="${slide.mobileImage}" media="(max-width: 639px)" fetchpriority="high" />\n    <link rel="preload" as="image" href="${slide.image}" media="(min-width: 640px)" fetchpriority="high" />\n    `
                            : `<link rel="preload" as="image" href="${slide.image}" fetchpriority="high" />\n    `;
                    }
                }
            } catch {
                html = '';
            }
            homeHints = { at: Date.now(), html };
            return html;
        };
        // Link previews (WhatsApp, Facebook, Google) read this HTML without running any script, and they need full web
        // addresses: a relative og:image shows no picture. So the page is sent with the full address filled in, plus a
        // canonical link to the main address (FRONTEND_URL, else the address the visitor used).
        const pageFor = async (req) => {
            const hints = req.path === '/' ? await homeLcpHints() : '';
            const page = hints ? shell.replace('<title data-seo-default>', `${hints}<title data-seo-default>`) : shell;
            const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
            const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
            const visited = /^[a-z0-9.-]+(:\d+)?$/i.test(host) && /^https?$/.test(proto) ? `${proto}://${host}` : '';
            const site = (process.env.FRONTEND_URL || '').trim().replace(/\/$/, '') || visited;
            if (!site) return page;
            const url = `${site}${req.path === '/' ? '/' : req.path.replace(/\/$/, '')}`;
            return page
                .replaceAll('content="/og-image.png"', `content="${site}/og-image.png"`)
                .replace('<title data-seo-default>', `<link data-seo-default rel="canonical" href="${url}" />\n    <meta data-seo-default property="og:url" content="${url}" />\n    <title data-seo-default>`);
        };
        app.use(express.static(distDir, {
            index: false, // the page itself is sent below, with full addresses filled in
            setHeaders: (res, filePath) => {
                const file = filePath.split(path.sep).join('/');
                // Hashed build assets and the font files never change; the logo and catalog pictures change rarely, so a
                // returning phone reuses them for a day (and shows them instantly while it quietly refreshes for a week).
                // HTML must always be re-checked so a deploy shows up at once.
                if (file.includes('/assets/') || file.includes('/fonts/')) res.set('Cache-Control', 'public, max-age=31536000, immutable');
                else if (file.includes('/catalog/') || file.includes('/brand/')) res.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
                else res.set('Cache-Control', 'no-cache');
            },
        }));
        // Page routes only: a missing file (anything with an extension, or under /assets) must 404, not return HTML.
        app.get(/^\/(?!api\/|uploads\/|assets\/)[^.]*$/, async (req, res) => {
            res.set('Cache-Control', 'no-cache');
            res.type('html').send(await pageFor(req));
        });
    }

    app.use((req, res) => {
        sendError(res, 'Not found', 404);
    });

    // Final error handler, catches express.json's body-parse errors etc.
    app.use((err, req, res, next) => {
        if (res.headersSent) return next(err);
        console.error(err);
        // A body over the limit is a 413 (it was reported as a plain 400); anything else the parser rejects stays a 400.
        if (err.status === 413 || err.type === 'entity.too.large') return sendError(res, 'The request is too large', 413);
        sendError(res, 'Invalid request', 400);
    });

    return app;
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '@/services/api';
import { DEFAULT_SITE_CONTENT } from '@/data/defaultContent';
import { deepMerge } from '@/utils/deepMerge';

const SiteContentContext = createContext({
    content: DEFAULT_SITE_CONTENT,
    loading: true,
    pending: true,
    refetch: () => {},
});

/**
 * The email sign-up used to be called the "Chikit Circle", which reads like a second membership beside the Chikit Club. Content saved
 * with that name (the shop's stored settings) is shown with the plain wording instead, until someone edits it in the admin.
 */
function retireCircle(value) {
    if (typeof value === 'string') {
        if (/^(join )?the chikit circle[.!]?$/i.test(value.trim())) return 'Stay in the loop';
        // The offer tab's old line: "Join the Chikit circle and we will send your code right away."
        if (/^join (the )?chikit circle and /i.test(value.trim())) return value.trim().replace(/^join (the )?chikit circle and /i, 'Leave your email and ');
        return value.replace(/(join )?(the )?chikit circle/gi, (_, join) => (join ? 'Join Chikit updates' : 'Chikit updates'));
    }
    if (Array.isArray(value)) return value.map(retireCircle);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, retireCircle(v)]));
    return value;
}

const CACHE_KEY = 'chikit-site-content-v1';
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { return null; } };

export function SiteContentProvider({ children }) {
    // Start from the last copy we saw (refreshed below), so returning visitors never see placeholder text flip to the real text.
    const [raw, setRaw] = useState(readCache);
    const [loading, setLoading] = useState(true);

    const fetchContent = useCallback(() => {
        setLoading(true);
        api
            .get('/api/settings')
            .then((data) => { setRaw(data); try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ } })
            .catch(() => { /* keep whatever we already have (cached or defaults) */ })
            .finally(() => setLoading(false));
    }, []);

    useEffect(() => {
        fetchContent();
    }, [fetchContent]);

    const content = useMemo(() => {
        const merged = deepMerge(DEFAULT_SITE_CONTENT, raw ?? {});
        // 'sections' key order is the admin-defined homepage render order (see
        // backend SettingsRepository::fetchSections), deepMerge would otherwise
        // fall back to DEFAULT_SITE_CONTENT's fixed key order, so keep the API's order.
        if (raw?.sections) {
            // Sections added in a newer release may be missing from an older saved list (or an older API): slot each
            // in right after the default section that precedes it, enabled.
            const ordered = Object.keys(raw.sections);
            const defaults = Object.keys(DEFAULT_SITE_CONTENT.sections);
            const sections = { ...raw.sections };
            defaults.forEach((key, i) => {
                if (key in sections) return;
                let at = 0;
                for (let j = i - 1; j >= 0; j -= 1) {
                    const found = ordered.indexOf(defaults[j]);
                    if (found !== -1) { at = found + 1; break; }
                }
                ordered.splice(at, 0, key);
                sections[key] = DEFAULT_SITE_CONTENT.sections[key];
            });
            merged.sections = Object.fromEntries(ordered.map((key) => [key, sections[key]]));
        }
        return retireCircle(merged);
    }, [raw]);

    const value = useMemo(
        () => ({ content, loading, pending: loading && raw === null, refetch: fetchContent }),
        [content, loading, raw, fetchContent],
    );

    return (
        <SiteContentContext.Provider value={value}>
            {children}
        </SiteContentContext.Provider>
    );
}

export function useSiteContent() {
    return useContext(SiteContentContext);
}

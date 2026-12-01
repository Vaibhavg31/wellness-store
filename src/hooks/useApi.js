import { useState, useEffect, useCallback } from 'react';
import { api } from '@/services/api';

/** The shop's products. Only real ones are ever shown: when they cannot be fetched, `error` says so and `refetch` tries again. */
export function useProducts() {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const fetchProducts = useCallback(async (cancelledRef) => {
        try {
            setLoading(true);
            setError(null);
            const data = await api.get('/api/products');
            if (cancelledRef?.current) return;
            setProducts(Array.isArray(data) ? data : []);
        } catch (err) {
            if (cancelledRef?.current) return;
            setProducts([]);
            setError(err instanceof Error ? err.message : 'Failed to load products');
        } finally {
            if (!cancelledRef?.current) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const cancelledRef = { current: false };
        fetchProducts(cancelledRef);
        return () => { cancelledRef.current = true; };
    }, [fetchProducts]);

    return { products, loading, error, refetch: fetchProducts };
}

export function useProduct(id) {
    const [product, setProduct] = useState(null);
    const [loading, setLoading] = useState(true);
    // True when the shop could not be asked (offline, server trouble), as opposed to "there is no such product".
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);

    useEffect(() => {
        if (!id) return undefined;

        let cancelled = false;
        setLoading(true);
        setFailed(false);
        api
            .get(`/api/products/${id}`)
            .then((data) => { if (!cancelled) setProduct(data); })
            .catch((err) => {
                if (cancelled) return;
                setProduct(null);
                setFailed(err?.status !== 404);
            })
            .finally(() => { if (!cancelled) setLoading(false); });

        return () => { cancelled = true; };
    }, [id, attempt]);

    return { product, loading, failed, retry };
}

export function useTrendingProducts() {
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        let cancelled = false;
        api
            .get('/api/products/trending')
            .then((data) => { if (!cancelled) setProducts(Array.isArray(data) ? data : []); })
            .catch(() => { if (!cancelled) setProducts([]); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, []);
    return { products, loading };
}

/**
 * @param {'slider'|'stacked'|'product'|null} [target] Which display this is
 *   for, a banner only comes back if it's tagged for that target (or
 *   'both', except 'product' which is never included in 'both'). Omit to
 *   get every enabled non-product banner.
 * @param {string|null} [productId] Required when target is 'product', scopes
 *   to banners an admin attached to that one product's page.
 */
export function useBanners(target = null, productId = null) {
    const [banners, setBanners] = useState([]);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        if (target === 'product' && !productId) {
            setBanners([]);
            setLoading(false);
            return undefined;
        }
        let cancelled = false;
        const params = new URLSearchParams();
        if (target) params.set('target', target);
        if (target === 'product' && productId) params.set('productId', productId);
        const query = params.toString();
        const path = query ? `/api/banners?${query}` : '/api/banners';
        api
            .get(path)
            .then((data) => { if (!cancelled) setBanners(Array.isArray(data) ? data : []); })
            .catch(() => { if (!cancelled) setBanners([]); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [target, productId]);
    return { banners, loading };
}

// The header, the footer and the page all list the categories: one request serves them for a minute, and a page opened
// later starts with the list already drawn.
let categoriesRequest = null;
let categoriesFetchedAt = 0;
let categoriesCache = null;
const fetchCategories = () => {
    if (!categoriesRequest || Date.now() - categoriesFetchedAt > 60_000) {
        categoriesFetchedAt = Date.now();
        categoriesRequest = api.get('/api/categories')
            .then((data) => { categoriesCache = Array.isArray(data) ? data : []; return categoriesCache; })
            .catch(() => { categoriesRequest = null; return categoriesCache ?? []; });
    }
    return categoriesRequest;
};

export function useCategories() {
    const [categories, setCategories] = useState(() => categoriesCache ?? []);
    const [loading, setLoading] = useState(() => categoriesCache === null);
    useEffect(() => {
        let cancelled = false;
        fetchCategories().then((data) => { if (!cancelled) { setCategories(data); setLoading(false); } });
        return () => { cancelled = true; };
    }, []);
    return { categories, loading };
}

export function useBundles() {
    const [bundles, setBundles] = useState([]);
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        let cancelled = false;
        api
            .get('/api/bundles')
            .then((data) => { if (!cancelled) setBundles(Array.isArray(data) ? data : []); })
            .catch(() => { if (!cancelled) setBundles([]); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, []);
    return { bundles, loading };
}

export function useCategory(slug) {
    const [category, setCategory] = useState(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);
    useEffect(() => {
        if (!slug) return undefined;
        let cancelled = false;
        // Moving to another category starts over, so the previous one's name is not shown above the new one's products.
        setLoading(true);
        setFailed(false);
        setCategory(null);
        api
            .get(`/api/categories/${slug}`)
            .then((data) => { if (!cancelled) setCategory(data); })
            .catch((err) => { if (!cancelled) setFailed(err?.status !== 404); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [slug, attempt]);
    return { category, loading, failed, retry };
}

export function useReviews(productId) {
    const [reviews, setReviews] = useState([]);
    const [loading, setLoading] = useState(true);
    const fetchReviews = useCallback(async (cancelledRef) => {
        try {
            const query = productId ? `?productId=${productId}` : '';
            const data = await api.get(`/api/reviews${query}`);
            if (!cancelledRef?.current) setReviews(data);
        } catch {
            if (!cancelledRef?.current) setReviews([]);
        } finally {
            if (!cancelledRef?.current) setLoading(false);
        }
    }, [productId]);
    useEffect(() => {
        const cancelledRef = { current: false };
        fetchReviews(cancelledRef);
        return () => { cancelledRef.current = true; };
    }, [fetchReviews]);
    return { reviews, loading, refetch: fetchReviews };
}

// The header, the phone menu and the offer pages all ask for the offers; share one request for a minute.
let offersRequest = null;
let offersFetchedAt = 0;
// The last answer, so a page opened later starts with the offers already drawn (no empty first frame, no jump).
let offersCache = null;
const fetchOffers = () => {
    if (!offersRequest || Date.now() - offersFetchedAt > 60_000) {
        offersFetchedAt = Date.now();
        offersRequest = api.get('/api/offers')
            .then((data) => { offersCache = Array.isArray(data) ? data : []; return offersCache; })
            .catch(() => { offersRequest = null; return offersCache ?? []; });
    }
    return offersRequest;
};

/** The offer pages that are live right now ("Pick any 3", "Buy 1 Get 1 Free" …). */
export function useOffers() {
    const [offers, setOffers] = useState(() => offersCache ?? []);
    const [loading, setLoading] = useState(() => offersCache === null);
    useEffect(() => {
        let cancelled = false;
        fetchOffers().then((data) => { if (!cancelled) { setOffers(data); setLoading(false); } });
        return () => { cancelled = true; };
    }, []);
    return { offers, loading };
}

import { useEffect, useMemo, useRef, useState } from 'react';
import Seo from '@/components/seo/Seo';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, LayoutGrid, SlidersHorizontal } from 'lucide-react';
import CategoryRail from '@/components/shop/CategoryRail';
import CategoryScroller from '@/components/home/CategoryScroller';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import Breadcrumbs from '@/components/ui/Breadcrumbs';
import Button from '@/components/ui/Button';
import LoadError from '@/components/ui/LoadError';
import SearchField from '@/components/shop/SearchField';
import FilterSheet from '@/components/shop/FilterSheet';
import ShopFilters, { ActiveFilters } from '@/components/shop/ShopFilters';
import ProductGrid, { ProductGridSkeleton } from '@/components/shop/ProductGrid';
import { filterProducts } from '@/utils/filterProducts';
import { useProducts, useCategories } from '@/hooks/useApi';
import { trackEvent } from '@/utils/analytics';

const SORT_OPTIONS = [
    { value: 'relevance', label: 'Best match' },
    { value: 'newest', label: 'Newest' },
    { value: 'price-low', label: 'Price: low to high' },
    { value: 'price-high', label: 'Price: high to low' },
    { value: 'popularity', label: 'Most popular' },
];

const DEFAULT_FILTERS = { search: '', category: 'all', tag: 'all', maxPrice: Infinity, sort: 'newest' };

export default function ShopPage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const { products, loading, error, refetch } = useProducts();
    const { categories } = useCategories();
    const [filterOpen, setFilterOpen] = useState(false);
    const [filters, setFilters] = useState(DEFAULT_FILTERS);

    const ceiling = useMemo(() => (products.length ? Math.max(...products.map((p) => p.price)) : 5000), [products]);

    // URL query (?category=&search=&sort=&tag=) seeds the filters, so links from the header, footer and categories work.
    useEffect(() => {
        const next = {};
        ['category', 'search', 'sort', 'tag'].forEach((key) => {
            const value = searchParams.get(key);
            if (value) next[key] = value;
        });
        // A search starts on "Best match"; clearing it goes back to "Newest" (unless a sort was chosen in the link).
        if (next.search && !next.sort) next.sort = 'relevance';
        setFilters((prev) => ({ ...prev, search: '', sort: prev.sort === 'relevance' ? 'newest' : prev.sort, ...next }));
    }, [searchParams]);

    const tags = useMemo(() => {
        const seen = new Set();
        products.forEach((p) => (p.tags ?? []).forEach((t) => seen.add(t)));
        return [...seen].sort((a, b) => a.localeCompare(b));
    }, [products]);

    // The round category row at the top of the list: "All products" first, then each category with its picture.
    const railItems = useMemo(() => [{ id: 'all', label: 'All products', icon: LayoutGrid }, ...categories.map((c) => ({ id: c.slug, label: c.label, image: c.image }))], [categories]);

    const activeCategory = filters.category !== 'all' ? categories.find((c) => c.slug === filters.category) : null;
    const searched = Boolean(filters.search.trim());
    const heading = searched ? `Results for “${filters.search.trim()}”` : (activeCategory?.label ?? 'Shop all');
    const blurb = searched ? 'Everything in the range that matches your search.' : (activeCategory?.description || 'Lab-tested, clean-label Ayurvedic wellness.');
    const maxPrice = filters.maxPrice === Infinity ? ceiling : filters.maxPrice;
    // "Best match" only makes sense while there is something being searched for.
    const sortOptions = filters.search.trim() ? SORT_OPTIONS : SORT_OPTIONS.filter((o) => o.value !== 'relevance');
    const filtered = useMemo(
        () => filterProducts(products, { ...filters, minPrice: 0, maxPrice }, categories),
        [products, filters, maxPrice, categories],
    );

    // Funnel: what people search for (and whether we had it). Waits until they stop typing; each term is counted once.
    const searchTerm = filters.search.trim().toLowerCase();
    const lastSearchSent = useRef('');
    useEffect(() => {
        if (loading || searchTerm.length < 2 || searchTerm === lastSearchSent.current) return undefined;
        const timer = setTimeout(() => {
            lastSearchSent.current = searchTerm;
            trackEvent('search', { label: searchTerm, qty: filtered.length, path: '/shop', pageType: 'shop' });
        }, 1500);
        return () => clearTimeout(timer);
    }, [searchTerm, loading, filtered.length]);

    const update = (key, value) => {
        setFilters((prev) => {
            const next = { ...prev, [key]: value };
            if (key === 'search') {
                if (String(value).trim() && prev.sort === 'newest') next.sort = 'relevance';
                if (!String(value).trim() && prev.sort === 'relevance') next.sort = 'newest';
            }
            return next;
        });
        if (key === 'search') {
            const next = new URLSearchParams(searchParams);
            if (String(value).trim()) next.set('search', value);
            else next.delete('search');
            setSearchParams(next, { replace: true });
        }
    };

    // On a phone the plain shop is one straight page: a bar of categories sticks under the header, lights up the section on screen and glides to a
    // section when tapped. As soon as anything is searched, filtered or sorted, the shop is the usual single list of what matches.
    const phone = !useMediaQuery('(min-width: 1024px)');
    const sectioned = phone && !searched && filters.category === 'all' && filters.tag === 'all' && filters.maxPrice === Infinity && filters.sort === 'newest';

    const filtersActive = filters.category !== 'all' || filters.tag !== 'all' || filters.maxPrice !== Infinity || filters.search;
    const reset = () => {
        setFilters(DEFAULT_FILTERS);
        setSearchParams({}, { replace: true });
    };

    // Faceted counts: each group counts what would be shown if that row were picked, given the other filters.
    const counts = useMemo(() => {
        const base = { ...filters, minPrice: 0, maxPrice };
        const category = {};
        categories.forEach((c) => { category[c.slug] = filterProducts(products, { ...base, category: c.slug }, categories).length; });
        const tag = {};
        tags.forEach((t) => { tag[t] = filterProducts(products, { ...base, tag: t }, categories).length; });
        return { category, tag, categoryTotal: filterProducts(products, { ...base, category: 'all' }, categories).length };
    }, [products, categories, tags, filters, maxPrice]);

    const activeCount = [filters.category !== 'all', filters.tag !== 'all', filters.maxPrice !== Infinity && filters.maxPrice < ceiling].filter(Boolean).length;
    const panel = (idPrefix) => (
        <ShopFilters categories={categories} tags={tags} filters={filters} counts={counts} ceiling={ceiling} maxPrice={maxPrice} onChange={update} idPrefix={idPrefix} />
    );

    return (
        <>
            <Seo title="Shop Ayurvedic Wellness Products" description="Shop lab-tested, clean-label Ayurvedic supplements, juices, gummies and personal care from Chikit. Free delivery on larger orders, easy returns and cash on delivery." path="/shop" />
            <header className="border-b border-line bg-canvas-alt">
                <div className="container-page pb-5 pt-4 sm:pb-8 sm:pt-6">
                    <Breadcrumbs crumbs={[{ label: 'Home', href: '/' }, { label: 'Shop', href: activeCategory || searched ? '/shop' : undefined }, ...(activeCategory ? [{ label: activeCategory.label }] : [])]} className="mb-3" />
                    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
                        <div className="min-w-0">
                            <h1 className="text-h2 sm:text-h1">{heading}</h1>
                            <p className="mt-1.5 max-w-2xl text-small text-muted sm:text-body">{blurb}</p>
                        </div>
                    </div>
                    {!sectioned && <CategoryRail className="mt-5 sm:mt-6" surface="alt" label="Shop by category" items={railItems} activeId={filters.category} onSelect={(id) => update('category', id)} loading={categories.length === 0} />}
                </div>
            </header>

            {sectioned && (
                <>
                    <div className="container-page pt-5">
                        <SearchField value={filters.search} onChange={(v) => update('search', v)} placeholder="Search products…" className="mb-3" />
                        <div className="flex items-center gap-3">
                            <Button variant="outline" onClick={() => setFilterOpen(true)} className="flex-1">
                                <SlidersHorizontal size={16} aria-hidden="true" /> Filters &amp; sort
                            </Button>
                        </div>
                    </div>
                    {error ? <div className="container-page py-8"><LoadError onRetry={refetch} /></div> : <CategoryScroller products={products} loading={loading} />}
                    {/* A shop with nothing on sale (every product switched off) still says so, instead of showing an empty page. */}
                    {!loading && !error && products.length === 0 && <div className="container-page py-10"><ProductGrid products={[]} emptyMessage="New products are on the way. Please check back soon." /></div>}
                </>
            )}

            {!sectioned && <div className="container-page py-6 lg:grid lg:grid-cols-[15rem_1fr] lg:gap-14 lg:py-12">
                <aside className="hidden lg:block" aria-label="Filters">
                    <div className="sticky top-28">
                        <div className="mb-5 flex items-center justify-between border-b border-line pb-4">
                            <h2 className="font-sans text-h4">Filters</h2>
                            {filtersActive && <button type="button" onClick={reset} className="text-small font-medium text-muted underline underline-offset-4 hover:text-primary">Clear all</button>}
                        </div>
                        {panel('d')}
                    </div>
                </aside>

                <section aria-labelledby="shop-products" className="min-w-0">
                    <h2 id="shop-products" className="sr-only">Products</h2>
                    {/* On a phone the search sits in the page and the Filters / Sort row sticks under the header while the list scrolls; wider screens keep one row. */}
                    <div className="contents sm:flex sm:items-center sm:gap-3">
                        <SearchField value={filters.search} onChange={(v) => update('search', v)} placeholder="Search products…" className="mb-3 sm:mb-0 sm:flex-1" />
                        <div className="sticky top-[var(--header-offset,0px)] z-20 -mx-4 flex items-center gap-3 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                            <Button variant="outline" onClick={() => setFilterOpen(true)} className="flex-1 lg:hidden">
                                <SlidersHorizontal size={16} aria-hidden="true" /> Filters
                                {activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-primary text-caption leading-none text-white">{activeCount}</span>}
                            </Button>
                            <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
                                <label className="sr-only" htmlFor="shop-sort">Sort products</label>
                                <select
                                    id="shop-sort"
                                    value={filters.sort}
                                    onChange={(e) => update('sort', e.target.value)}
                                    className="h-11 w-full min-w-0 appearance-none rounded-full border border-line-strong bg-surface pl-4 pr-10 text-small text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                                >
                                    {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                </select>
                                <ChevronDown size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                            </div>
                        </div>
                    </div>

                    <div className="mb-6 mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line pb-4">
                        <p className="text-small text-muted" aria-live="polite">
                            {loading || error ? ' ' : <><span className="font-semibold text-ink">{filtered.length}</span> {filtered.length === 1 ? 'product' : 'products'}</>}
                        </p>
                        <ActiveFilters filters={filters} categories={categories} ceiling={ceiling} onRemove={update} onClear={reset} />
                    </div>

                    {loading ? <ProductGridSkeleton /> : error ? <LoadError onRetry={refetch} /> : <ProductGrid products={filtered} emptyMessage={products.length ? 'No products match your filters. Try adjusting them.' : 'New products are on the way. Please check back soon.'} />}
                    {!loading && !error && filtered.length === 0 && filtersActive && (
                        <div className="-mt-6 flex justify-center pb-10">
                            <Button variant="outline" onClick={reset}>Clear search and filters</Button>
                        </div>
                    )}
                </section>
            </div>}

            <FilterSheet
                isOpen={filterOpen}
                onClose={() => setFilterOpen(false)}
                categories={categories}
                tags={tags}
                filters={filters}
                counts={counts}
                ceiling={ceiling}
                maxPrice={maxPrice}
                onChange={update}
                sortOptions={sortOptions}
                resultCount={filtered.length}
                activeCount={activeCount}
                onReset={reset}
            />
        </>
    );
}

import { useMemo, useState } from 'react';
import Seo, { SITE_URL } from '@/components/seo/Seo';
import { breadcrumbJsonLd } from '@/utils/seoSchema';
import { useParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import LoadError from '@/components/ui/LoadError';
import SearchField from '@/components/shop/SearchField';
import ProductGrid, { ProductGridSkeleton } from '@/components/shop/ProductGrid';
import { filterProducts } from '@/utils/filterProducts';
import { useProducts, useCategory } from '@/hooks/useApi';

export default function CategoryPage() {
    const { slug = '' } = useParams();
    const [search, setSearch] = useState('');
    const { category, loading: categoryLoading, failed: categoryFailed, retry: retryCategory } = useCategory(slug);
    const { products, loading: productsLoading, error: productsError, refetch } = useProducts();

    const items = useMemo(() => {
        const inCategory = products.filter((p) => p.category === slug);
        if (!search.trim()) return inCategory;
        return filterProducts(inCategory, { search, category: 'all', minPrice: 0, maxPrice: Infinity, sort: 'newest' });
    }, [products, slug, search]);

    if (!categoryLoading && !category && categoryFailed) {
        return <div className="container-page py-8"><LoadError as="h1" what="this category" onRetry={() => { retryCategory(); refetch(); }} /></div>;
    }

    if (!categoryLoading && !category) {
        return (
            <div className="container-page py-24 text-center">
                <h1>Category not found</h1>
                <Button to="/shop" variant="outline" className="mt-6">Back to shop</Button>
            </div>
        );
    }

    return (
        <>
            {category && (
                <Seo
                    title={category.label}
                    description={category.description || `Shop ${category.label} from Chikit: lab-tested Ayurvedic wellness.`}
                    path={`/category/${slug}`}
                    image={category.image}
                    jsonLd={breadcrumbJsonLd(SITE_URL, [{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop' }, { name: category.label, path: `/category/${slug}` }])}
                />
            )}
            <PageHeader
                compact
                crumbs={[{ label: 'Home', href: '/' }, { label: 'Shop', href: '/shop' }, { label: category?.label ?? '…' }]}
                eyebrow="Collection"
                title={category?.label ?? 'Loading…'}
                description={category?.description}
            />
            <div className="container-page py-8 lg:py-12">
                <h2 className="sr-only">Products</h2>
                <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-small text-muted" aria-live="polite">{!productsLoading && !productsError && `${items.length} ${items.length === 1 ? 'product' : 'products'}`}</p>
                    <SearchField value={search} onChange={setSearch} placeholder={`Search in ${category?.label ?? 'collection'}…`} className="sm:w-72" />
                </div>
                {productsLoading || categoryLoading ? <ProductGridSkeleton /> : productsError ? <LoadError onRetry={refetch} /> : <ProductGrid products={items} emptyMessage="No products in this collection yet." />}
            </div>
        </>
    );
}

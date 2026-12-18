import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, MapPin } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import SignInPrompt from '@/components/auth/SignInPrompt';
import DeliveryAddressForm from '@/components/checkout/DeliveryAddressForm';
import { validateDeliveryAddress } from '@/utils/validateAddress';
import { useSingleFlight } from '@/hooks/useSingleFlight';
import { PH } from '@/constants/placeholders';

const MAX_ADDRESSES = 3;

/**
 * "Add a new address" from checkout: the whole address form on a page of its own, so checkout itself only has to show the address that
 * was chosen. Saving puts the shopper back at checkout with the new address already selected.
 */
export default function CheckoutAddressPage() {
    const { token, user, updateUser } = useAuth();
    const navigate = useNavigate();
    const [form, setForm] = useState({ label: 'Home', name: user?.name || '', phone: user?.phone || '', address: '', landmark: '', city: '', state: '', pincode: '' });
    const [errors, setErrors] = useState({});
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(user?.addresses ?? null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!token) return;
        api.get('/api/users/addresses', token).then(setSaved).catch(() => {});
    }, [token]);

    const save = useSingleFlight(async () => {
        const found = validateDeliveryAddress(form);
        if (!form.name?.trim()) found.name = 'Full name is required';
        setErrors(found);
        if (Object.keys(found).length > 0) { setError('Please complete all required fields.'); return; }
        setLoading(true);
        setError('');
        try {
            const created = await api.post('/api/users/addresses', form, token);
            updateUser({ addresses: [...(saved ?? []), created], lastUsedAddressId: created.id });
            navigate('/checkout', { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the address');
        } finally {
            setLoading(false);
        }
    });

    if (!token) return <SignInPrompt icon={MapPin} title="Add a delivery address" description="Sign in to save an address and carry on to checkout." redirect="/checkout/address" />;

    const full = (saved?.length ?? 0) >= MAX_ADDRESSES;
    return (
        <div className="container-page max-w-2xl py-8 lg:py-12">
            <Link to="/checkout" className="group mb-5 inline-flex items-center gap-2 text-small text-muted hover:text-primary">
                <ChevronLeft size={16} className="transition-transform group-hover:-translate-x-0.5" aria-hidden="true" /> Back to checkout
            </Link>
            <p className="eyebrow mb-2">Delivery</p>
            <h1 className="text-h2">Add a new address</h1>
            <p className="mt-2 text-muted">It is saved to your account, and you come straight back to checkout with it selected.</p>

            {full ? (
                <div className="mt-6 rounded-lg border border-line bg-surface p-5 text-small">
                    <p className="text-ink">You already have {MAX_ADDRESSES} saved addresses, which is the most you can keep. Delete one in your account, then add this one.</p>
                    <div className="mt-4 flex gap-3"><Button to="/account">Open my account</Button><Button to="/checkout" variant="outline">Back to checkout</Button></div>
                </div>
            ) : (
                <form className="mt-6 space-y-4 rounded-lg border border-line bg-surface p-5 sm:p-6" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
                    {error && <p className="rounded-lg bg-danger-tint px-4 py-3 text-small text-danger" role="alert">{error}</p>}
                    <Input label="Save it as" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder={PH.addressLabel} />
                    <Input kind="name" label="Full name" placeholder={PH.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} autoComplete="name" required />
                    <Input kind="phone" label="Mobile number (optional)" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder={PH.phone} hint="Leave empty to use your account mobile" autoComplete="tel" />
                    <DeliveryAddressForm value={form} onChange={setForm} errors={errors} />
                    <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                        <Button type="submit" size="lg" disabled={loading} className="sm:flex-1">{loading ? 'Saving…' : 'Save and use this address'}</Button>
                        <Button to="/checkout" variant="outline" size="lg">Cancel</Button>
                    </div>
                </form>
            )}
        </div>
    );
}

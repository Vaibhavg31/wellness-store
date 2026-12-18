import { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, MapPin, Phone, User, CreditCard, ChevronLeft, ChevronDown, ShoppingBag, X } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { EMAIL_HELP, isValidEmail } from '@/utils/fieldRules';
import { useAuth } from '@/contexts/AuthContext';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { formatPrice } from '@/utils/formatPrice';
import { imageUrl, api, ApiError } from '@/services/api';
import { payForOrder } from '@/utils/razorpay';
import { checkoutRefFor, forgetCheckoutRef } from '@/utils/checkoutRef';
import { useIntegrations } from '@/hooks/useIntegrations';
import { usePaymentPlan } from '@/hooks/usePaymentPlan';
import { isAwaitingPayment, paymentDeadline, shortOrderId } from '@/constants/orders';
import PaymentDue from '@/components/checkout/PaymentDue';
import { getAnalyticsIds, trackEvent } from '@/utils/analytics';
import { isValidPincode } from '@/utils/pincodeLookup';
import { validateDeliveryAddress } from '@/utils/validateAddress';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import EmptyState from '@/components/ui/EmptyState';
import UserAvatar from '@/components/ui/UserAvatar';
import CheckoutSteps from '@/components/checkout/CheckoutSteps';
import CheckoutSection from '@/components/checkout/CheckoutSection';
import OrderPlaced from '@/components/checkout/OrderPlaced';
import PaymentOptions from '@/components/checkout/PaymentOptions';
import SavedAddressList from '@/components/checkout/SavedAddressList';
import CheckoutLoginGate from '@/components/checkout/CheckoutLoginGate';
import CheckoutInlineOtp, { normalizeCheckoutPhone } from '@/components/checkout/CheckoutInlineOtp';
import EmailVerificationBanner from '@/components/auth/EmailVerificationBanner';
import { DEV_SKIP_PHONE_VERIFY } from '@/hooks/useMsg91Otp';
import DeliveryAddressForm from '@/components/checkout/DeliveryAddressForm';
import CouponInput from '@/components/checkout/CouponInput';
import ActiveCoupons from '@/components/checkout/ActiveCoupons';
import PriceBreakdown from '@/components/checkout/PriceBreakdown';
import CartLinePrice, { isClubLine } from '@/components/cart/CartLinePrice';
import BagNotice from '@/components/cart/BagNotice';
import { PH } from '@/constants/placeholders';

const OTP_FLOW_KEY = 'chikit-checkout-otp-flow';
const MAX_SAVED_ADDRESSES = 3;

function normalizePhone(value) {
    return normalizeCheckoutPhone(value);
}

/** Pincode the shopper already checked on a product page, saves retyping it here (saved addresses still take priority). */
function readSavedPincode() {
    try {
        const saved = localStorage.getItem('chikit-pincode') || '';
        return /^\d{6}$/.test(saved) ? saved : '';
    } catch {
        return '';
    }
}

function clearOtpFlow() {
    try {
        sessionStorage.removeItem(OTP_FLOW_KEY);
    } catch {
        /* ignore */
    }
}

function isAccountPhoneVerified(user, phoneDigits) {
    if (!user?.phoneVerified || phoneDigits.length !== 10) return false;
    return normalizePhone(user.phone || '') === phoneDigits;
}

/** The bag as the order and quote routes read it. */
const orderLines = (items) => items.map((item) => ({
    productId: item.product.id,
    variantId: item.product.variantId || undefined,
    bundleId: item.product.bundleId || undefined,
    offerId: item.product.offerId || undefined,
    offerGroup: item.product.offerGroup || undefined,
    title: item.product.title,
    price: item.product.price,
    quantity: item.quantity,
    image: item.product.images?.[0],
}));

export default function CheckoutPage() {
    const { items, total: bagTotal, couponCode, couponOnlineBlocked, setPayMode, clearCart, syncPrices, applyServerPrices, recheckCoupon } = useCart();
    const { user, token, isAuthenticated, updateUser, logout } = useAuth();

    // Fresh prices and stock before paying, and a product the shop removed meanwhile is taken out with a note (BagNotice),
    // instead of the order failing at "Place order".
    useEffect(() => {
        syncPrices();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // The server prices the bag the way an order is charged; any line that differs (an offer or bundle price too) is
    // brought up to date before the shopper pays. Asked again whenever the bag's contents change.
    const bagKey = items.map((i) => [i.product.id, i.product.variantId || '', i.product.bundleId || '', i.product.offerId || '', i.product.offerGroup || '', i.quantity].join(':')).join('|');
    // Why this bag cannot be ordered as it is (sold out, an offer or bundle that ended), said before "Place order" is tapped.
    const [bagProblem, setBagProblem] = useState('');
    useEffect(() => {
        if (!bagKey) return undefined;
        let stale = false;
        const timer = setTimeout(() => {
            api.post('/api/orders/quote', { items: orderLines(items) }, token || undefined)
                .then((quote) => { if (!stale) { setBagProblem(''); applyServerPrices(quote.lines); } })
                .catch((err) => { if (!stale) setBagProblem(err instanceof ApiError && err.status === 400 ? err.message : ''); });
        }, 600);
        return () => { stale = true; clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bagKey, token]);
    const { content, refetch: refetchContent } = useSiteContent();
    const { razorpayKeyId, razorpayReady: RAZORPAY_ENABLED } = useIntegrations();

    const { razorpayAvailable, codAvailable, codFeeSetting } = usePaymentPlan();

    const otpEnabled = content.services?.otpEnabled !== false;
    const skipPhoneVerify = DEV_SKIP_PHONE_VERIFY || !otpEnabled;

    const defaultPayment = razorpayAvailable ? 'razorpay' : codAvailable ? 'cod' : 'cod';

    const [summaryOpen, setSummaryOpen] = useState(false);
    const [placed, setPlaced] = useState(null);
    // An online order whose payment did not complete: { order, message }. The form makes way for "try again / pay on delivery".
    const [pendingPay, setPendingPay] = useState(null);
    // An unpaid online order from earlier (another tab, or before a refresh) that can still be paid.
    const [resumable, setResumable] = useState(null);

    // The success view below renders in place (no route change), so the
    // pathname-based ScrollToTop never fires, without this, the customer
    // stays scrolled wherever they were on the form (often the footer) and
    // never sees the confirmation.
    useEffect(() => {
        if (placed || pendingPay) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }, [placed, pendingPay]);

    useEffect(() => {
        if (!token) return undefined;
        let cancelled = false;
        api.get('/api/orders', token)
            .then((list) => {
                if (cancelled || !Array.isArray(list)) return;
                const open = list.find((o) => isAwaitingPayment(o) && paymentDeadline(o).getTime() > Date.now());
                setResumable(open || null);
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [token]);
    // Funnel: a visitor with items who opens checkout (a guest sees the sign-in step first), then reaches the details form.
    const hasItems = items.length > 0;
    const funnelSent = useRef({ start: false, form: false });
    useEffect(() => {
        if (!hasItems || placed) return;
        if (!funnelSent.current.start) {
            funnelSent.current.start = true;
            trackEvent('checkout_start', { path: '/checkout', pageType: 'checkout', value: bagTotal, qty: items.length });
        }
        if (isAuthenticated && !funnelSent.current.form) {
            funnelSent.current.form = true;
            trackEvent('checkout_form', { path: '/checkout', pageType: 'checkout', value: bagTotal, qty: items.length });
        }
    }, [hasItems, placed, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [otpActive, setOtpActive] = useState(false);
    const [verifiedPhone, setVerifiedPhone] = useState('');
    const [addressErrors, setAddressErrors] = useState({});
    const [savedAddresses, setSavedAddresses] = useState(user?.addresses || []);
    const [selectedAddressId, setSelectedAddressId] = useState('');
    const otpSectionRef = useRef(null);
    const addressSectionRef = useRef(null);
    const skipVerifyRequestRef = useRef('');
    const submittingRef = useRef(false);

    const [form, setForm] = useState({
        name: user?.name || '',
        email: user?.email || '',
        phone: user?.phone || '',
        address: '',
        city: '',
        state: '',
        landmark: '',
        pincode: readSavedPincode(),
        payment: defaultPayment,
    });

    // Cash on delivery costs a little extra (set in the admin); paying online never does. What the shopper pays is the bag plus that charge.
    const codFee = form.payment === 'cod' ? codFeeSetting : 0;
    // The bag works out its coupon discount for the way the shopper chooses to pay (an online-only coupon gives nothing on cash on delivery).
    useEffect(() => {
        setPayMode(form.payment);
        return () => setPayMode('');
    }, [form.payment, setPayMode]);
    const total = Math.round((bagTotal + codFee) * 100) / 100;

    useEffect(() => {
        setForm((prev) => {
            if (prev.payment === 'razorpay' && razorpayAvailable) return prev;
            if (prev.payment === 'cod' && codAvailable) return prev;
            return { ...prev, payment: defaultPayment };
        });
    }, [razorpayAvailable, codAvailable, defaultPayment]);

    useEffect(() => {
        if (user) {
            setForm((prev) => ({
                ...prev,
                name: prev.name || user.name || '',
                email: prev.email || user.email || '',
                phone: prev.phone || user.phone || '',
            }));
            const accountPhone = normalizePhone(user.phone || '');
            if (user.phoneVerified && accountPhone.length === 10) {
                setVerifiedPhone(accountPhone);
            }
        }
    }, [user]);

    useEffect(() => {
        if (!token) return;
        api.get('/api/users/addresses', token)
            .then((list) => {
                setSavedAddresses(list);
                const lastUsedId = user?.lastUsedAddressId;
                const lastUsed = lastUsedId ? list.find((a) => a.id === lastUsedId) : null;
                const defaultAddr = list.find((a) => a.isDefault) || list[0];
                const prefillAddr = lastUsed || defaultAddr;
                if (prefillAddr) {
                    setSelectedAddressId(prefillAddr.id);
                    setForm((prev) => {
                        if (prev.address.trim()) return prev;
                        return {
                            ...prev,
                            name: prefillAddr.name || prev.name,
                            phone: prefillAddr.phone || prev.phone,
                            address: prefillAddr.address || '',
                            landmark: prefillAddr.landmark || '',
                            city: prefillAddr.city || '',
                            state: prefillAddr.state || '',
                            pincode: prefillAddr.pincode || '',
                        };
                    });
                }
            })
            .catch(() => {});
    }, [token, user?.lastUsedAddressId]);

    const applySavedAddress = (addr) => {
        setSelectedAddressId(addr.id);
        setForm((prev) => ({
            ...prev,
            name: addr.name || prev.name,
            phone: addr.phone || prev.phone,
            address: addr.address || '',
            landmark: addr.landmark || '',
            city: addr.city || '',
            state: addr.state || '',
            pincode: addr.pincode || '',
        }));
        setAddressErrors({});
    };

    const clearAddressFields = () => {
        setSelectedAddressId('');
        setForm((prev) => ({
            ...prev,
            address: '',
            landmark: '',
            city: '',
            state: '',
            pincode: '',
        }));
        setAddressErrors({});
    };

    const hasAddressInput = Boolean(
        form.address.trim() ||
        form.landmark?.trim() ||
        form.city.trim() ||
        form.state?.trim() ||
        form.pincode.trim(),
    );

    const handleAddressFormChange = (next) => {
        if (selectedAddressId) {
            const saved = savedAddresses.find((a) => a.id === selectedAddressId);
            if (saved) {
                const edited =
                    next.address !== (saved.address || '') ||
                    (next.landmark || '') !== (saved.landmark || '') ||
                    next.city !== (saved.city || '') ||
                    (next.state || '') !== (saved.state || '') ||
                    next.pincode !== (saved.pincode || '');
                if (edited) {
                    setSelectedAddressId('');
                }
            }
        }
        setForm(next);
    };

    useEffect(() => {
        const phoneDigits = normalizePhone(form.phone);
        if (isAccountPhoneVerified(user, phoneDigits)) {
            setVerifiedPhone(phoneDigits);
            setOtpActive(false);
            clearOtpFlow();
            return;
        }

        try {
            const raw = sessionStorage.getItem(OTP_FLOW_KEY);
            if (!raw) return;
            const saved = JSON.parse(raw);
            if (saved?.phone === phoneDigits && phoneDigits.length === 10) {
                setOtpActive(true);
            }
        } catch {
            /* ignore corrupt session data */
        }
    }, [form.phone, user]);

    useEffect(() => {
        if (!skipPhoneVerify || !token) return undefined;

        const digits = normalizePhone(form.phone);
        if (digits.length !== 10) {
            skipVerifyRequestRef.current = '';
            return undefined;
        }
        if (skipVerifyRequestRef.current && skipVerifyRequestRef.current !== digits) {
            skipVerifyRequestRef.current = '';
        }
        if (isAccountPhoneVerified(user, digits) || verifiedPhone === digits) return undefined;
        if (skipVerifyRequestRef.current === digits) return undefined;

        skipVerifyRequestRef.current = digits;
        let cancelled = false;

        api.post('/api/auth/confirm-phone-otp', { phone: digits, otp: '' }, token)
            .then((res) => {
                if (!cancelled) {
                    updateUser({ phone: res.phone, phoneVerified: true });
                    setVerifiedPhone(res.phone);
                    setOtpActive(false);
                    setError('');
                    clearOtpFlow();
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    skipVerifyRequestRef.current = '';
                    setError(err instanceof Error ? err.message : 'Could not verify mobile number');
                }
            });

        return () => {
            cancelled = true;
        };
    }, [form.phone, token, user, verifiedPhone, updateUser, skipPhoneVerify]);

    const phoneDigits = normalizePhone(form.phone);
    const isPhoneVerified = phoneDigits.length === 10 && (
        isAccountPhoneVerified(user, phoneDigits) ||
        verifiedPhone === phoneDigits
    );
    const phoneReady = isPhoneVerified || (skipPhoneVerify && phoneDigits.length === 10);
    const emailVerified = user?.emailVerified !== false;

    const addressComplete = Boolean(
        form.address.trim() &&
        form.city.trim() &&
        form.state?.trim() &&
        isValidPincode(form.pincode),
    );

    const submitOrder = useCallback(async () => {
        const shippingAddress = form.landmark?.trim()
            ? `${form.address.trim()}, ${form.landmark.trim()}`
            : form.address.trim();

        const request = {
            items: orderLines(items),
            couponCode: (couponOnlineBlocked ? '' : couponCode) || undefined,
            // What this page showed: the server refuses to charge a different total without asking again.
            expectedTotal: Math.round(total * 100) / 100,
            customerEmail: form.email,
            addressBook: {
                selectedId: selectedAddressId || undefined,
                address: form.address.trim(),
                landmark: form.landmark?.trim() || '',
            },
            shipping: {
                name: form.name,
                phone: form.phone,
                address: shippingAddress,
                landmark: form.landmark?.trim() || undefined,
                city: form.city,
                state: form.state,
                pincode: form.pincode,
            },
            payment: form.payment,
        };
        // Sent again after a lost answer (or tapped twice), the same checkout gets the same order back, not a second one.
        const checkoutRef = checkoutRefFor(JSON.stringify(request));
        const order = await api.post('/api/orders', { ...request, checkoutRef, analytics: getAnalyticsIds() }, token);

        const refreshUser = async () => {
            try {
                const me = await api.get('/api/auth/me', token);
                updateUser(me);
            } catch {
                /* ignore */
            }
        };

        if (form.payment === 'razorpay') {
            // A failed or closed payment does not cancel the order: it is held for a while and the shopper can try again,
            // pay on delivery instead, or cancel (see PaymentDue). The bag is only emptied once the order is paid or switched.
            const result = await payForOrder({
                order,
                token,
                start: { keyId: order.razorpayKeyId || razorpayKeyId, orderId: order.razorpayOrderId, amount: order.razorpayAmount ?? Math.round(order.total * 100) },
                prefill: { name: form.name, email: form.email, phone: normalizePhone(form.phone) },
            });
            if (result.status === 'paid') {
                forgetCheckoutRef();
                setPlaced(result.order);
                clearCart();
                await refreshUser();
                return;
            }
            setResumable(null);
            setPendingPay({ order: result.order, message: result.message || '', fromBag: true });
            return;
        }

        forgetCheckoutRef();
        setPlaced(order);
        clearCart();
        await refreshUser();
    }, [items, total, couponCode, couponOnlineBlocked, form, token, clearCart, selectedAddressId, updateUser, razorpayKeyId]);

    // An earlier unpaid order resumed here may hold different items from the bag; the bag is only emptied when it is that order.
    const bagMatches = useCallback((order) => {
        const key = (productId, variantId, qty) => `${productId}|${variantId || ''}|${qty}`;
        const a = items.map((i) => key(i.product.id, i.product.variantId, i.quantity)).sort().join(',');
        const b = (order.items || []).map((i) => key(i.productId, i.variantId, i.quantity)).sort().join(',');
        return a === b;
    }, [items]);

    const finishPaid = useCallback(async (order, fromBag = true) => {
        forgetCheckoutRef();
        setPendingPay(null);
        setResumable(null);
        setPlaced(order);
        if (fromBag || bagMatches(order)) clearCart();
        try { updateUser(await api.get('/api/auth/me', token)); } catch { /* ignore */ }
    }, [clearCart, token, updateUser, bagMatches]);

    if (items.length === 0 && !placed && !pendingPay) {
        return (
            <div className="container-page py-16">
                <EmptyState as="h1" icon={ShoppingBag} title="Nothing to checkout" description="Add items to your bag and come back when you're ready." actionLabel="Continue shopping" actionHref="/shop" />
            </div>
        );
    }

    if (!isAuthenticated) {
        return <CheckoutLoginGate />;
    }

    const openPhoneVerify = () => {
        const digits = normalizePhone(form.phone);
        if (digits.length !== 10) {
            setError('Enter a valid 10-digit mobile number');
            return;
        }
        setError('');
        setOtpActive(true);
        try {
            sessionStorage.setItem(OTP_FLOW_KEY, JSON.stringify({ phone: digits }));
        } catch {
            /* ignore */
        }
        requestAnimationFrame(() => {
            otpSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
    };

    const closePhoneVerify = () => {
        setOtpActive(false);
        clearOtpFlow();
    };

    const handlePhoneVerified = (phone10) => {
        updateUser({ phone: phone10, phoneVerified: true });
        setVerifiedPhone(phone10);
        setOtpActive(false);
        setError('');
        clearOtpFlow();
    };

    const validateAddress = () => {
        const errs = validateDeliveryAddress(form);
        setAddressErrors(errs);
        return Object.keys(errs).length === 0;
    };

    const canPlaceOrder = razorpayAvailable || codAvailable;

    const handlePlaceOrder = async () => {
        setError('');
        if (!canPlaceOrder) {
            setError('No payment methods are available for your order.');
            return;
        }

        if (!emailVerified) {
            setError('Please verify your email before placing an order. Check your inbox or resend the verification email below.');
            return;
        }

        const digits = normalizePhone(form.phone);
        if (digits.length !== 10) {
            setError('Enter a valid 10-digit mobile number');
            return;
        }

        if (!phoneReady) {
            if (skipPhoneVerify) {
                setError('Enter a valid 10-digit mobile number');
                return;
            }
            if (otpActive) {
                setError('Please enter and confirm the OTP sent to your phone.');
            } else {
                openPhoneVerify();
            }
            return;
        }

        if (form.email.trim() && !isValidEmail(form.email)) {
            setError(EMAIL_HELP);
            return;
        }
        if (!form.name.trim() || !form.email.trim()) {
            setError('Please fill in your name and email.');
            return;
        }
        if (!validateAddress()) {
            setError('Please complete your delivery address.');
            requestAnimationFrame(() => {
                addressSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
            return;
        }

        // A ref, not just the `loading` state: state only updates after the next render, so a fast double tap (or a slow
        // phone) could start two orders before the button had been disabled.
        if (submittingRef.current) return;
        submittingRef.current = true;
        setLoading(true);
        try {
            await submitOrder();
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                logout();
                setError('Your session expired. Please sign in again to place your order.');
                return;
            }
            if (err instanceof ApiError && err.code === 'PRICE_CHANGED') {
                // Product prices come with the answer; the delivery fee and coupon are asked for again, or the same
                // old total would be refused every time until the page was reloaded.
                applyServerPrices(err.quote?.lines);
                refetchContent();
                recheckCoupon();
            }
            setError(err instanceof Error ? err.message : 'Failed to place order');
        } finally {
            submittingRef.current = false;
            setLoading(false);
        }
    };

    if (placed) return <OrderPlaced placed={placed} />;

    if (pendingPay) {
        const pendingOrder = pendingPay.order;
        const stillWaiting = isAwaitingPayment(pendingOrder);
        return (
            <div className="container-page py-8 lg:py-12">
                <div className="mx-auto max-w-xl space-y-5">
                    <div>
                        <p className="eyebrow mb-2">Secure checkout</p>
                        <h1 className="text-h2">{stillWaiting ? 'Your order is saved' : 'Order update'}</h1>
                    </div>
                    {stillWaiting ? (
                        <PaymentDue
                            order={pendingOrder}
                            token={token}
                            variant="checkout"
                            codAllowed={codAvailable}
                            message={pendingPay.message}
                            prefill={{ name: form.name, email: form.email, phone: normalizePhone(form.phone) }}
                            onPaid={(o) => finishPaid(o, pendingPay.fromBag)}
                            onChanged={(o) => setPendingPay((p) => ({ ...p, order: o, message: '' }))}
                            onCancelled={() => {
                                setPendingPay(null);
                                setError('Your unpaid order was cancelled. Your bag is just as you left it.');
                            }}
                        />
                    ) : (
                        <div className="rounded-lg border border-line bg-surface p-5 text-small text-ink" role="status">
                            {pendingPay.message || (pendingOrder.status === 'cancelled'
                                ? 'This order was cancelled because the payment did not come through. Your bag is just as you left it.'
                                : 'This order has been updated.')}
                        </div>
                    )}
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <Button variant="outline" className="sm:flex-1" to={`/orders/${pendingOrder.id}`}>View order {shortOrderId(pendingOrder.id)}</Button>
                        {!stillWaiting && <Button className="sm:flex-1" onClick={() => setPendingPay(null)}>Back to checkout</Button>}
                    </div>
                </div>
            </div>
        );
    }

    const ctaLabel = loading
        ? (form.payment === 'razorpay' ? 'Opening Razorpay…' : 'Placing order…')
        // With mobile verification switched off nothing is verified, so the button always says what it does; a missing
        // number is explained when it is pressed.
        : phoneReady || skipPhoneVerify
            ? (form.payment === 'razorpay' ? 'Pay securely' : 'Place order')
            : 'Verify mobile & continue';

    const currentStep = addressComplete ? 2 : phoneReady ? 1 : 0;
    const placeOrderDisabled = loading || !canPlaceOrder;

    const onPhoneChange = (e) => {
        const next = e.target.value.replace(/[^\d+\s-]/g, '');
        const nextDigits = normalizePhone(next);
        setForm({ ...form, phone: next });
        if (otpActive) return;
        if (isAccountPhoneVerified(user, nextDigits)) {
            setVerifiedPhone(nextDigits);
            setOtpActive(false);
            clearOtpFlow();
            return;
        }
        if (nextDigits !== verifiedPhone) {
            setVerifiedPhone('');
            setOtpActive(false);
            clearOtpFlow();
        }
    };

    return (
        <div className="container-page py-8 lg:py-12">
            <Link to="/cart" className="group mb-5 inline-flex items-center gap-2 text-small text-muted hover:text-primary">
                <ChevronLeft size={16} className="transition-transform group-hover:-translate-x-0.5" aria-hidden="true" /> Back to bag
            </Link>

            <div className="mb-6">
                <p className="eyebrow mb-2">Secure checkout</p>
                <h1 className="text-h2">Complete your order</h1>
            </div>

            <CheckoutSteps activeIndex={currentStep} />
            <BagNotice className="mb-6" />
            {bagProblem && (
                <p role="alert" className="mb-6 rounded-lg bg-danger-tint px-4 py-3 text-small text-danger">
                    {bagProblem} <Link to="/cart" className="font-semibold underline">Open your bag</Link>
                </p>
            )}

            {/* Mobile / tablet, single sticky CTA */}
            <div className="sticky top-16 z-30 -mx-4 mb-6 space-y-2 border-b border-line bg-surface px-4 py-3 shadow-sm sm:-mx-6 sm:px-6 lg:hidden">
                {error && <p className="rounded-md bg-danger-tint px-3 py-2 text-caption text-danger" role="alert">{error}</p>}
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-caption text-muted">{items.length} item{items.length !== 1 ? 's' : ''}</p>
                        <p className="font-display text-h4 leading-tight text-primary">{formatPrice(total)}</p>
                    </div>
                    <Button onClick={handlePlaceOrder} disabled={placeOrderDisabled} className="shrink-0">{ctaLabel}</Button>
                </div>
            </div>

            <p className="mb-6 flex items-center gap-3 rounded-lg bg-primary-tint p-4 text-small text-ink">
                <UserAvatar user={user} size="md" signedIn />
                <span className="min-w-0">
                    Signed in as <strong>{user?.name || user?.email}</strong>
                    {isPhoneVerified && <span className="ml-2 inline-flex items-center gap-1 font-medium text-success"><CheckCircle size={14} aria-hidden="true" /> Verified</span>}
                </span>
            </p>

            {!emailVerified && <EmailVerificationBanner className="mb-6" />}

            {resumable && (
                <div className="mb-6 flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary-soft p-4 text-small text-ink sm:flex-row sm:items-center sm:justify-between" role="status">
                    <p className="min-w-0">
                        Order <span className="font-mono">{shortOrderId(resumable.id)}</span> ({formatPrice(resumable.total)}) is waiting for its payment until{' '}
                        <strong>{paymentDeadline(resumable).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</strong>.
                    </p>
                    <div className="flex shrink-0 gap-2">
                        <Button size="sm" onClick={() => setPendingPay({ order: resumable, message: '', fromBag: false })}>Complete payment</Button>
                        <Button size="sm" variant="ghost" onClick={() => setResumable(null)}>Dismiss</Button>
                    </div>
                </div>
            )}

            <form className="grid gap-8 lg:grid-cols-5 lg:gap-10" noValidate onSubmit={(e) => { e.preventDefault(); handlePlaceOrder(); }}>
                <div className="order-2 space-y-6 lg:order-1 lg:col-span-3">
                    <CheckoutSection icon={User} title="Contact details">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Input kind="name" label="Full name" placeholder={PH.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required />
                            <Input kind="email" label="Email" type="email" placeholder={PH.email} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" required />
                            <div className="sm:col-span-2" ref={otpSectionRef}>
                                <div className="flex items-end gap-2">
                                    <div className="min-w-0 flex-1">
                                        <Input kind="phone" label="Mobile number" type="tel" value={form.phone} onChange={onPhoneChange} placeholder={PH.phone} autoComplete="tel" required disabled={otpActive && !isPhoneVerified} />
                                    </div>
                                    {normalizePhone(form.phone).length === 10 && !isPhoneVerified && !otpActive && !skipPhoneVerify && (
                                        <Button variant="outline" onClick={openPhoneVerify} className="shrink-0">Verify mobile</Button>
                                    )}
                                    {isPhoneVerified && <span className="mb-3 inline-flex shrink-0 items-center gap-1 text-small font-medium text-success"><CheckCircle size={16} aria-hidden="true" /> Verified</span>}
                                </div>
                                <p className="mt-2 text-small text-muted">
                                    {isPhoneVerified
                                        ? isAccountPhoneVerified(user, phoneDigits)
                                            ? 'Your account mobile is verified. No OTP needed for future orders.'
                                            : 'This number is verified for your order.'
                                        : skipPhoneVerify
                                            ? 'We use this number for delivery updates.'
                                            : otpActive
                                                ? 'Tap Send OTP below, then enter the code from SMS.'
                                                : 'Verify your mobile once. It stays verified on your account.'}
                                </p>

                                {!skipPhoneVerify && (
                                    <CheckoutInlineOtp phone={form.phone} token={token} active={otpActive && !isPhoneVerified} onVerified={handlePhoneVerified} onCancel={closePhoneVerify} />
                                )}
                            </div>
                        </div>
                    </CheckoutSection>

                    <CheckoutSection ref={addressSectionRef} icon={MapPin} title="Delivery address" className="scroll-mt-40">
                        {savedAddresses.length > 0 ? (
                            <>
                                <SavedAddressList addresses={savedAddresses} selectedId={selectedAddressId} onSelect={applySavedAddress} max={MAX_SAVED_ADDRESSES} error={selectedAddressId ? Object.values(addressErrors)[0] : ''} />
                                {/* A saved address that is missing a part (an older entry) is completed right here. */}
                                {selectedAddressId && !addressComplete && (
                                    <div className="mt-5 border-t border-line pt-5">
                                        <p className="mb-4 text-small font-semibold text-ink">Complete this address</p>
                                        <DeliveryAddressForm value={form} onChange={handleAddressFormChange} errors={addressErrors} compact />
                                    </div>
                                )}
                            </>
                        ) : (
                            <div>
                                <div className="mb-4 flex items-center justify-between gap-2">
                                    <p className="text-small font-semibold text-ink">Address details</p>
                                    {hasAddressInput && (
                                        <Button variant="ghost" size="sm" onClick={clearAddressFields}><X size={14} aria-hidden="true" /> Clear</Button>
                                    )}
                                </div>
                                <DeliveryAddressForm value={form} onChange={handleAddressFormChange} errors={addressErrors} compact />
                                <p className="mt-3 text-caption text-muted">Saved to your account when you place the order, so next time you only choose it.</p>
                            </div>
                        )}
                    </CheckoutSection>

                    <CheckoutSection icon={CreditCard} title="Payment">
                        <PaymentOptions
                            couponNotice={couponOnlineBlocked ? `Your coupon ${couponCode} works with online payment only. Choose Pay online to use it.` : ''}
                            codFee={codFeeSetting}
                            value={form.payment}
                            onChange={(payment) => setForm({ ...form, payment })}
                            razorpayAvailable={razorpayAvailable}
                            codAvailable={codAvailable}
                            onlineEnabledInSettings={content.payments?.onlinePaymentEnabled !== false}
                            razorpayConfigured={RAZORPAY_ENABLED}
                        />
                    </CheckoutSection>

                    <div className="space-y-4 lg:hidden">
                        {error && <p className="rounded-lg bg-danger-tint px-4 py-3 text-small text-danger" role="alert">{error}</p>}
                        <p className="flex items-center justify-between px-1">
                            <span className="text-small text-muted">Total payable</span>
                            <span className="font-display text-h3 text-primary">{formatPrice(total)}</span>
                        </p>
                        <Button size="lg" className="w-full" onClick={handlePlaceOrder} disabled={placeOrderDisabled}>{ctaLabel}</Button>
                    </div>
                </div>

                <aside className="order-1 space-y-6 lg:order-2 lg:col-span-2" aria-label="Order summary">
                    <ActiveCoupons variant="sidebar" />

                    <div className="space-y-5 rounded-lg border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-28 lg:p-8">
                        <h2 className="hidden font-sans text-h4 lg:block">Order summary</h2>
                        {/* Phone: the summary folds away so the form is the first thing to fill in; the total stays in view. */}
                        <button
                            type="button"
                            onClick={() => setSummaryOpen((open) => !open)}
                            aria-expanded={summaryOpen}
                            aria-controls="checkout-summary"
                            className="flex w-full items-center justify-between gap-3 text-left lg:hidden"
                        >
                            <span className="min-w-0">
                                <span className="block font-sans text-h4">Order summary</span>
                                <span className="block text-caption text-muted">{items.length} item{items.length !== 1 ? 's' : ''} · {summaryOpen ? 'tap to hide' : 'tap for items and price details'}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2 font-display text-h4 text-primary">{formatPrice(total)} <ChevronDown size={18} className={`text-muted transition-transform ${summaryOpen ? 'rotate-180' : ''}`} aria-hidden="true" /></span>
                        </button>

                        <div id="checkout-summary" className={`space-y-5 ${summaryOpen ? 'block' : 'hidden'} lg:block`}>
                        <ul className="max-h-80 space-y-3 overflow-y-auto pr-1">
                            {items.map((item) => (
                                <li key={`${item.product.id}-${item.product.variantId || ''}`} className="flex gap-3">
                                    <img src={imageUrl(item.product.images[0])} alt="" width="56" height="64" className="h-16 w-14 shrink-0 rounded-md object-cover" />
                                    <div className="min-w-0 flex-1">
                                        <p className="line-clamp-2 text-small font-medium leading-snug text-ink">{item.product.title}</p>
                                        <p className="text-small text-muted">{item.product.offerKind === 'bogo' ? <span className="font-semibold text-success">Buy {item.quantity / 2} + {item.quantity / 2} FREE</span> : <>Qty: {item.quantity}</>}{isClubLine(item.product) && <span className="ml-2 text-accent-ink">Chikit Club price</span>}</p>
                                        <CartLinePrice product={item.product} quantity={item.quantity} align="start" className="mt-0.5 text-small" />
                                    </div>
                                </li>
                            ))}
                        </ul>

                        <div className="space-y-2 border-t border-line pt-4 text-small">
                            <CouponInput compact />
                            <PriceBreakdown totalClassName="text-primary" codFee={codFee} payment={form.payment} />
                        </div>
                        </div>

                        {error && <p className="hidden rounded-lg bg-danger-tint p-3 text-small text-danger lg:block" role="alert">{error}</p>}

                        <div className="hidden lg:block">
                            <Button size="lg" className="w-full" onClick={handlePlaceOrder} disabled={placeOrderDisabled}>{ctaLabel}</Button>
                        </div>
                        {!skipPhoneVerify && <p className="hidden items-center justify-center gap-2 text-caption text-muted lg:flex"><Phone size={14} className="text-primary" aria-hidden="true" /> Mobile verified once per account</p>}
                    </div>
                </aside>
            </form>
        </div>
    );
}

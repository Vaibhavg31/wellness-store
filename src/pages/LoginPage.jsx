import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ShoppingBag, Shield, Truck, Leaf } from 'lucide-react';
import GoogleSignInButton, { useGoogleSignIn } from '@/components/auth/GoogleSignInButton';
import { useIntegrations } from '@/hooks/useIntegrations';
import AuthShell from '@/components/auth/AuthShell';
import AuthSlider from '@/components/auth/AuthSlider';
import AuthPhone from '@/components/auth/AuthPhone';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import AutoHeight from '@/components/ui/AutoHeight';
import SwipePanels from '@/components/ui/SwipePanels';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { useAuth, ADMIN_PATH } from '@/contexts/AuthContext';
import { useCustomerSession } from '@/hooks/useCustomerSession';
import { BRAND_NAME, BRAND_DESCRIPTION } from '@/constants';
import { ApiError } from '@/services/api';
import { PH } from '@/constants/placeholders';

function getSafeRedirect(path) {
    if (!path || !path.startsWith('/') || path.startsWith('//') || path.startsWith('/login')) {
        return '/';
    }
    return path;
}

export default function LoginPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const redirectTo = getSafeRedirect(searchParams.get('redirect'));
    const isCheckoutLogin = redirectTo === '/checkout';
    const isAdminAccess = redirectTo === ADMIN_PATH || redirectTo.startsWith(`${ADMIN_PATH}/`);

    const { loginWithEmail, registerWithEmail, isAuthenticated, isAdmin, adminLogin } = useAuth();
    const { welcomeUser } = useCustomerSession();
    const { configured: GOOGLE_ENABLED, enabled: googleSignInEnabled } = useGoogleSignIn();
    const { verifyByEmail } = useIntegrations();

    const [mode, setMode] = useState('signin');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [name, setName] = useState('');
    const [rememberMe, setRememberMe] = useState(false);
    const [adminUser, setAdminUser] = useState('');
    const [adminPass, setAdminPass] = useState('');
    const [showStudioLogin, setShowStudioLogin] = useState(false);

    const wide = useMediaQuery('(min-width: 1024px)') && !isAdminAccess;

    useEffect(() => {
        if (isAdmin) navigate(ADMIN_PATH, { replace: true });
        // A signed-in shopper asking for the studio stays here to sign in as the team: the studio would send them straight back.
        else if (isAuthenticated && !isAdminAccess) navigate(redirectTo, { replace: true });
    }, [isAdmin, isAuthenticated, isAdminAccess, navigate, redirectTo]);

    const goAfterLogin = (role, adminRedirect, userName) => {
        if (role === 'admin') {
            navigate(adminRedirect || ADMIN_PATH, { replace: true });
        } else if (isAdminAccess) {
            setError('This account cannot open the Studio. Sign in with a shop admin account.');
            setLoading(false);
        } else {
            welcomeUser(userName);
            navigate(redirectTo, { replace: true });
        }
    };

    const handleEmailSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (mode === 'signup') {
            if (password !== confirmPassword) {
                setError('Passwords do not match');
                return;
            }
            if (!name.trim()) {
                setError('Full name is required');
                return;
            }
        }

        setLoading(true);
        let leaving = false; // once we are heading to another page, keep the button busy until this screen is replaced
        try {
            if (mode === 'signin') {
                const res = await loginWithEmail(email, password, rememberMe);
                leaving = true;
                goAfterLogin(res.role, res.redirect, res.user?.name);
                return;
            }

            const res = await registerWithEmail(email, password, name.trim(), confirmPassword);
            if (res.pendingVerification) {
                leaving = true;
                navigate(
                    `/verify-email-pending?email=${encodeURIComponent(res.email || email)}&redirect=${encodeURIComponent(redirectTo)}`,
                    { replace: true },
                );
                return;
            }

            leaving = true;
            goAfterLogin('customer', null, res.user?.name);
        } catch (err) {
            if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
                leaving = true;
                navigate(
                    `/verify-email-pending?email=${encodeURIComponent(err.email || email)}&redirect=${encodeURIComponent(redirectTo)}`,
                    { replace: true },
                );
                return;
            }
            setError(err instanceof Error ? err.message : 'Sign-in failed');
        } finally {
            if (!leaving) setLoading(false);
        }
    };

    const handleAdminLogin = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        let leaving = false;
        try {
            await adminLogin(adminUser, adminPass);
            leaving = true;
            navigate(ADMIN_PATH, { replace: true });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Invalid studio credentials');
        } finally {
            if (!leaving) setLoading(false);
        }
    };

    const googleProps = {
        onSignedIn: (res) => { setError(''); goAfterLogin(res.role, res.redirect, res.user?.name); },
        onError: setError,
        onBusy: setLoading,
    };

    const panelCopy = isAdminAccess
        ? {
            heading: <>Run the store<br />from one <span className="text-primary italic">Studio</span></>,
            body: `Sign in with your ${googleSignInEnabled ? 'admin Google account' : 'studio account'} to manage products, orders, and storefront content for ${BRAND_NAME}.`,
        }
        : isCheckoutLogin
            ? {
                heading: <>You&apos;re one step<br />from <span className="text-primary italic">checkout</span></>,
                body: 'Sign in to save your address book, track this order, and check out in seconds.',
            }
            : {
                heading: <>Ayurveda that fits<br />your <span className="text-primary italic">everyday</span></>,
                body: BRAND_DESCRIPTION,
            };

    const aside = (
        <>
            <h2 className="text-h2">{panelCopy.heading}</h2>
            <p className="mt-5 max-w-md text-lead text-muted">{panelCopy.body}</p>
            <ul className="mt-10 space-y-4">
                {[
                    { icon: Shield, label: 'FSSAI certified' },
                    { icon: Truck, label: 'Cash on delivery across India' },
                    { icon: Leaf, label: 'Lab-tested purity' },
                ].map(({ icon: Icon, label }) => (
                    <li key={label} className="flex items-center gap-3 font-medium text-ink">
                        <span className="grid size-10 place-items-center rounded-full bg-surface text-primary"><Icon size={18} aria-hidden="true" /></span>
                        {label}
                    </li>
                ))}
            </ul>
        </>
    );

    /** One sign-in / sign-up form (heading, fields, submit). The fields are shared, so nothing typed is lost when switching. */
    const renderPanel = (panel) => (
        <div className="space-y-6">
            <div className="text-center">
                {isCheckoutLogin && (
                    <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-primary-tint px-3 py-1 text-caption font-semibold text-primary-deep">
                        <ShoppingBag size={14} aria-hidden="true" /> Checkout login
                    </p>
                )}
                {mode === panel ? <h1 className="text-h2">{panel === 'signin' ? (isCheckoutLogin ? 'Sign in to buy' : 'Sign in') : 'Create account'}</h1> : <p className="text-h2 font-display">{panel === 'signin' ? 'Sign in' : 'Create account'}</p>}
                <p className="mt-2 text-small text-muted">
                    {panel === 'signup'
                        ? (verifyByEmail ? 'Enter your details and we will email you a secure link to verify and sign in' : 'Enter your details to create your account')
                        : (googleSignInEnabled ? 'Use email and password, or continue with Google' : 'Use your email and password')}
                </p>
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-4">
                {panel === 'signup' && <Input kind="name" label="Full name" placeholder={PH.name} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />}
                <Input kind="email" label="Email" type="email" placeholder={PH.email} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
                <Input label="Password" type="password" placeholder={panel === 'signin' ? PH.password : PH.newPassword} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={panel === 'signin' ? 'current-password' : 'new-password'} />
                {panel === 'signup' && <Input label="Confirm password" type="password" placeholder={PH.confirmPassword} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" />}
                {panel === 'signin' && (
                    <div className="flex items-center justify-between text-small">
                        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-muted">
                            <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="size-4 rounded border-line-strong accent-primary" />
                            Remember me
                        </label>
                        <Link to="/forgot-password" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">Forgot password?</Link>
                    </div>
                )}
                {panel === 'signup' && verifyByEmail && <p className="text-center text-caption text-muted">We&apos;ll send a link to confirm your email. Open it to finish signing up.</p>}
                <Button size="lg" className="w-full" type="submit" loading={loading}>{panel === 'signin' ? 'Sign in with email' : 'Create account'}</Button>
            </form>
        </div>
    );
    const googleBlock = googleSignInEnabled ? <GoogleSignInButton {...googleProps} text={mode === 'signup' ? 'signup_with' : 'continue_with'} /> : null;
    const orDivider = googleSignInEnabled && (
        <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-line" />
            <span className="text-caption uppercase tracking-wider text-muted">or</span>
            <span className="h-px flex-1 bg-line" />
        </div>
    );
    const errorBlock = <AutoHeight>{error && <p className="rounded-lg bg-danger-tint p-3 text-center text-small text-danger" role="alert">{error}</p>}</AutoHeight>;
    const terms = (
        <p className="text-center text-caption text-muted">
            By signing in you agree to our <Link to="/terms" className="underline">Terms</Link> &amp; <Link to="/privacy" className="underline">Privacy Policy</Link>
        </p>
    );
    const switchMode = (next) => { setMode(next); setError(''); };
    const backProps = {
        backTo: isCheckoutLogin ? '/cart' : isAdminAccess ? '/' : '/shop',
        backLabel: isCheckoutLogin ? '← Back to bag' : isAdminAccess ? '← Back to store' : 'Continue shopping without signing in →',
    };

    // Large screens: one wide card whose brand panel slides between the two forms.
    if (wide) {
        const column = (panel) => (
            <div className="space-y-6">
                {renderPanel(panel)}
                {orDivider}
                {mode === panel && googleBlock}
                {mode === panel && errorBlock}
                {terms}
            </div>
        );
        return (
            <AuthShell wide animateHeight={false} {...backProps}>
                <AuthSlider
                    mode={mode}
                    onMode={switchMode}
                    signin={column('signin')}
                    signup={column('signup')}
                    points={['FSSAI certified', 'Cash on delivery across India', 'Lab-tested purity']}
                    copy={{
                        signin: { title: 'New to Chikit?', body: 'Create an account to save your addresses, track orders and check out in seconds.', action: 'Create account' },
                        signup: { title: 'Welcome back', body: 'Already have an account? Sign in to pick up right where you left off.', action: 'Sign in' },
                    }}
                />
            </AuthShell>
        );
    }

    // Phones and tablets: a brand header with the message for each side, the switch on its edge, the form card below.
    if (!isAdminAccess) {
        const checkoutCopy = { eyebrow: 'Almost there', title: 'One step from checkout', body: 'Sign in or create an account to save your address book and check out in seconds.' };
        const copy = isCheckoutLogin
            ? { signin: checkoutCopy, signup: checkoutCopy }
            : {
                signin: { eyebrow: 'Welcome back', title: 'Good to see you again', body: 'Sign in to pick up right where you left off.' },
                signup: { eyebrow: 'New to Chikit?', title: 'Create your account', body: 'With an account you can:' },
            };
        return (
            <AuthPhone mode={mode} onMode={switchMode} copy={copy} {...backProps}>
                <div className="space-y-6">
                    <SwipePanels index={mode === 'signin' ? 0 : 1}>
                        {['signin', 'signup'].map((panel) => <div key={panel}>{renderPanel(panel)}</div>)}
                    </SwipePanels>
                    {orDivider}
                    {googleBlock}
                    {errorBlock}
                    {terms}
                </div>
            </AuthPhone>
        );
    }

    const tabClass = (active) => `relative z-10 flex-1 rounded-full py-2.5 text-small font-medium transition-colors duration-300 ${active ? 'text-white' : 'text-muted hover:text-ink'}`;
    const notice = 'rounded-lg bg-accent-tint p-4 text-center text-small text-ink';

    return (
        <AuthShell
            aside={aside}
            animateHeight={false}
            backTo={isCheckoutLogin ? '/cart' : isAdminAccess ? '/' : '/shop'}
            backLabel={isCheckoutLogin ? '← Back to bag' : isAdminAccess ? '← Back to store' : 'Continue shopping without signing in →'}
        >
            <div className="space-y-6">
                {isAdminAccess ? (
                    <div className="text-center">
                        <h1 className="text-h2">Studio access</h1>
                        <p className="mt-2 text-small text-muted">{`Sign in with your ${googleSignInEnabled ? 'admin Google account' : 'studio username and password'} to open ${BRAND_NAME} Studio`}</p>
                    </div>
                ) : (
                    <>
                        <div className="relative flex rounded-full bg-canvas-alt p-1" role="tablist" aria-label="Sign in or sign up">
                            <span
                                aria-hidden="true"
                                className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-primary shadow-sm transition-transform duration-500 ease-[var(--ease-out-soft)]"
                                style={{ transform: mode === 'signup' ? 'translateX(100%)' : 'none' }}
                            />
                            <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => { setMode('signin'); setError(''); }} className={tabClass(mode === 'signin')}>Sign in</button>
                            <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setError(''); }} className={tabClass(mode === 'signup')}>Sign up</button>
                        </div>

                        {/* Two cards side by side; switching tabs swipes the track. Fields are shared, so nothing typed is lost. */}
                        <SwipePanels index={mode === 'signin' ? 0 : 1}>
                            {['signin', 'signup'].map((panel) => <div key={panel}>{renderPanel(panel)}</div>)}
                        </SwipePanels>

                        {googleSignInEnabled && (
                            <div className="flex items-center gap-3" aria-hidden="true">
                                <span className="h-px flex-1 bg-line" />
                                <span className="text-caption uppercase tracking-wider text-muted">or</span>
                                <span className="h-px flex-1 bg-line" />
                            </div>
                        )}
                    </>
                )}

                {googleSignInEnabled ? (
                    <GoogleSignInButton {...googleProps} />
                ) : GOOGLE_ENABLED ? null : !isAdminAccess && import.meta.env.DEV ? (
                    <p className={notice}>Add <code className="rounded bg-surface px-1 text-caption">GOOGLE_CLIENT_ID</code> to config.json (and restart) to enable Google sign-in.</p>
                ) : null}

                <AutoHeight>{error && <p className="rounded-lg bg-danger-tint p-3 text-center text-small text-danger" role="alert">{error}</p>}</AutoHeight>

                <p className="text-center text-caption text-muted">
                    By signing in you agree to our <Link to="/terms" className="underline">Terms</Link> &amp; <Link to="/privacy" className="underline">Privacy Policy</Link>
                </p>

                {isAdminAccess && (
                    <div className="border-t border-line pt-4">
                        <button type="button" onClick={() => setShowStudioLogin(!showStudioLogin)} aria-expanded={showStudioLogin} className="w-full text-center text-small text-muted hover:text-ink">
                            {showStudioLogin ? 'Hide studio credentials' : 'Use studio username & password'}
                        </button>
                        {showStudioLogin && (
                            <form onSubmit={handleAdminLogin} className="mt-4 space-y-4">
                                <Input label="Username or email" placeholder="Your admin username or email" value={adminUser} onChange={(e) => setAdminUser(e.target.value)} required />
                                <Input label="Password" type="password" placeholder={PH.password} value={adminPass} onChange={(e) => setAdminPass(e.target.value)} required />
                                <Button size="lg" className="w-full" type="submit" loading={loading}>Enter Studio</Button>
                            </form>
                        )}
                    </div>
                )}
            </div>
        </AuthShell>
    );
}

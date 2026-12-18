import { useState } from 'react';
import { CheckCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import { fieldProps } from '@/utils/fieldRules';

export default function NewsletterSection() {
    const { content } = useSiteContent();
    const { showToast } = useToast();
    const nl = content.newsletter;
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        setLoading(true);
        try {
            await api.post('/api/newsletter/subscribe', { email, source: 'homepage' });
            setSubmitted(true);
            setEmail('');
        } catch (err) {
            showToast(err?.status >= 400 && err.status < 500 && err.message ? err.message : 'Could not subscribe. Please try again.', 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="section bg-canvas">
            <div className="container-page">
                <div className="mx-auto max-w-2xl rounded-2xl border border-line bg-canvas-alt px-6 py-12 text-center text-ink sm:px-12">
                    <p className="eyebrow">{nl.badge}</p>
                    <h2 className="mt-3">{nl.title}</h2>
                    <p className="mt-3 text-muted">{nl.description}</p>

                    {submitted ? (
                        <p className="mt-8 inline-flex items-center gap-2 font-medium text-primary-deep" role="status">
                            <CheckCircle size={20} aria-hidden="true" /> {nl.successMessage}
                        </p>
                    ) : (
                        <form onSubmit={submit} className="mx-auto mt-8 flex max-w-md flex-col gap-3 sm:flex-row">
                            <label htmlFor="newsletter-email" className="sr-only">Email address</label>
                            <input
                                id="newsletter-email"
                                type="email"
                                required
                                value={email}
                                {...fieldProps({ kind: 'email', type: 'email' }, { onChange: (e) => setEmail(e.target.value) })}
                                placeholder="Your email address"
                                autoComplete="email"
                                className="h-12 w-full min-w-0 rounded-full sm:flex-1 bg-surface px-5 text-body text-ink placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary/30"
                            />
                            <Button type="submit" size="lg" loading={loading}>{nl.buttonLabel}</Button>
                        </form>
                    )}
                    <p className="mt-4 text-caption text-muted">{nl.disclaimer}</p>
                </div>
            </div>
        </section>
    );
}

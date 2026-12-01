import { useEffect } from 'react';
import { WifiOff } from 'lucide-react';
import Button from './Button';

/** Something could not be fetched: say so and offer another try (which also happens by itself when the connection returns). */
export default function LoadError({ what = 'the products', onRetry, as: Heading = 'h2' }) {
    useEffect(() => {
        if (!onRetry) return undefined;
        const retry = () => onRetry();
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [onRetry]);

    return (
        <div role="alert" className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
            <span className="mb-5 grid size-16 place-items-center rounded-full bg-primary-tint text-primary">
                <WifiOff size={28} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <Heading className="text-h3">We could not load {what}</Heading>
            <p className="mt-2 text-muted">Please check your internet connection and try again.</p>
            {onRetry && <Button onClick={() => onRetry()} className="mt-6">Try again</Button>}
        </div>
    );
}

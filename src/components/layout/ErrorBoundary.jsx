import { Component } from 'react';
import { useLocation } from 'react-router-dom';
import Button from '@/components/ui/Button';

const RELOAD_KEY = 'chikit-page-reload';
// What browsers say when a page's code cannot be fetched: no network, or the shop was updated and the old file is gone.
const LOAD_FAILURE = /dynamically imported module|Importing a module script failed|Failed to load module script|Unable to preload CSS|ChunkLoadError/i;

/** Reloads to pick up the new version, at most once a minute so a real fault cannot loop. */
function reloadOnce() {
    try {
        if (Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) || 0) < 60_000) return;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
        return;
    }
    window.location.reload();
}

class Boundary extends Component {
    state = { error: null, at: this.props.at };

    static getDerivedStateFromError(error) {
        return { error };
    }

    // Moving to another page gives it a fresh try.
    static getDerivedStateFromProps(props, state) {
        return props.at === state.at ? null : { at: props.at, error: null };
    }

    componentDidCatch(error) {
        console.error(error);
        if (LOAD_FAILURE.test(String(error?.message || error)) && navigator.onLine) reloadOnce();
    }

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div role="alert" className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
                <h1 className="text-h3">This page did not load</h1>
                <p className="mt-2 text-muted">Please check your internet connection and reload. Your bag is saved.</p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                    <Button onClick={() => window.location.reload()}>Reload page</Button>
                    <Button variant="outline" href="/">Go to home</Button>
                </div>
            </div>
        );
    }
}

/** Anything that goes wrong inside shows a way forward, never a blank screen. */
export default function ErrorBoundary({ children }) {
    const { pathname } = useLocation();
    return <Boundary at={pathname}>{children}</Boundary>;
}

import { useState, useEffect, useCallback, useRef } from 'react';

/** A value kept in localStorage. `sanitize` checks what is read back; changes made in other tabs show here too. */
export function useLocalStorage(key, initialValue, sanitize) {
    const read = useRef(null);
    read.current = (raw) => {
        let value = initialValue;
        try {
            if (raw) value = JSON.parse(raw);
        } catch {
            /* damaged: start again */
        }
        return sanitize ? sanitize(value) : value;
    };
    const [storedValue, setStoredValue] = useState(() => {
        try {
            return read.current(window.localStorage.getItem(key));
        }
        catch {
            return initialValue;
        }
    });
    // Without this, the next change made in this tab wrote its old copy over what another tab had just saved.
    useEffect(() => {
        const onStorage = (e) => {
            if (e.key === key || e.key === null) setStoredValue(read.current(e.key === null ? null : e.newValue));
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, [key]);
    // Resolve inside the functional setState form (not off the closed-over
    // `storedValue`) so two calls in the same tick, e.g. both awaited promise
    // handlers resolving before a re-render, each see the other's update
    // instead of the second one silently overwriting the first.
    const setValue = useCallback((value) => {
        setStoredValue((prev) => {
            const valueToStore = value instanceof Function ? value(prev) : value;
            try {
                window.localStorage.setItem(key, JSON.stringify(valueToStore));
            } catch {
                // ignore (private browsing / quota exceeded)
            }
            return valueToStore;
        });
    }, [key]);
    return [storedValue, setValue];
}
export { useScrollPosition } from './useScrollPosition';
export function useDebounce(value, delay) {
    const [debouncedValue, setDebouncedValue] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setDebouncedValue(value), delay);
        return () => clearTimeout(timer);
    }, [value, delay]);
    return debouncedValue;
}

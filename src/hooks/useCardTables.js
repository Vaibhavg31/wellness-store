import { useEffect } from 'react';

/**
 * On a phone a wide admin table scrolls sideways and its buttons end up off the screen. This marks every table inside the
 * admin page and copies each column heading onto its cells (data-label), so styles/admin.css can show one card per row
 * on narrow screens. Rows added later (search, filters, loading) are labelled as they appear.
 * A table that should stay a table gets data-cards="off".
 */
export function useCardTables(ref) {
    useEffect(() => {
        const root = ref.current;
        if (!root) return undefined;
        const label = () => {
            for (const table of root.querySelectorAll('table')) {
                if (table.dataset.cards === 'off' || table.closest('details')) continue;
                const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
                if (heads.length === 0) continue;
                if (!table.classList.contains('admin-cards')) table.classList.add('admin-cards');
                for (const row of table.querySelectorAll('tbody tr')) {
                    [...row.children].forEach((cell, i) => {
                        // The buttons column needs no name above it.
                        const text = cell.colSpan > 1 || /^actions?$/i.test(heads[i] || '') ? '' : heads[i] || '';
                        if (cell.getAttribute('data-label') !== text) cell.setAttribute('data-label', text);
                    });
                }
            }
        };
        label();
        // Only new or removed nodes are watched: setting the attributes above does not set the observer off again.
        const observer = new MutationObserver(label);
        observer.observe(root, { childList: true, subtree: true });
        return () => observer.disconnect();
    }, [ref]);
}

/**
 * One page-scroll lock shared by every modal, drawer and sheet. Each open surface takes a lock and gives it back when it
 * closes; the page only scrolls again when the last one is gone. (Each surface used to remember and restore the body's
 * overflow itself, so closing two stacked surfaces in the "wrong" order could leave the page stuck without a scrollbar.)
 * While locked, the scrollbar's width is kept as padding so the page behind does not jump sideways on desktop.
 *
 * The lock goes on the <html> element as well as <body>: the page sets `overflow-x: clip` on <html>, and a browser then no
 * longer hands <body>'s overflow to the window, so locking <body> alone left the page behind every popup free to scroll.
 */
let locks = 0;
let saved = null;

export function lockScroll() {
    locks += 1;
    if (locks > 1 || typeof document === 'undefined') return;
    const { body, documentElement } = document;
    const scrollbar = window.innerWidth - documentElement.clientWidth;
    saved = {
        bodyOverflow: body.style.overflow,
        paddingRight: body.style.paddingRight,
        htmlOverflow: documentElement.style.overflow,
        htmlOverscroll: documentElement.style.overscrollBehavior,
    };
    documentElement.style.overflow = 'hidden';
    documentElement.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    documentElement.style.setProperty('--scrollbar-comp', `${scrollbar}px`);
}

export function unlockScroll() {
    if (locks === 0) return;
    locks -= 1;
    if (locks > 0 || typeof document === 'undefined') return;
    const { body, documentElement } = document;
    body.style.overflow = saved?.bodyOverflow ?? '';
    body.style.paddingRight = saved?.paddingRight ?? '';
    documentElement.style.overflow = saved?.htmlOverflow ?? '';
    documentElement.style.overscrollBehavior = saved?.htmlOverscroll ?? '';
    documentElement.style.removeProperty('--scrollbar-comp');
    saved = null;
}

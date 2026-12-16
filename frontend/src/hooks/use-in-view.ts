import { useEffect, useRef, useState } from 'react';

export const prefersReducedMotion = () =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Options {
    once?: boolean;
    threshold?: number;
    rootMargin?: string;
}

/**
 * True once the element has scrolled into view (and stays true if once is set).
 * With reduced motion turned on, or no IntersectionObserver, it is true straight away.
 */
export function useInView<T extends Element>({
    once = true,
    threshold = 0.15,
    rootMargin = '0px 0px -10% 0px',
}: Options = {}) {
    const ref = useRef<T>(null);
    const [inView, setInView] = useState(false);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
            setInView(true);
            return;
        }
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setInView(true);
                    if (once) observer.disconnect();
                } else if (!once) {
                    setInView(false);
                }
            },
            { threshold, rootMargin }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [once, threshold, rootMargin]);

    return { ref, inView };
}
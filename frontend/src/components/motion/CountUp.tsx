import { useEffect, useRef, useState } from 'react';
import { useInView, prefersReducedMotion } from '@/hooks/use-in-view';
import { formatCount } from '@/lib/format';

/** Counts from 0 up to value once active turns true. Eases out, so it slows near the end. */
export function CountUp({ value, active, duration = 1400 }: { value: number; active: boolean; duration?: number }) {
    const [n, setN] = useState(0);

    useEffect(() => {
        if (!active) return;
        if (prefersReducedMotion()) {
            setN(value);
            return;
        }
        let frame = 0;
        const start = performance.now();
        const tick = (now: number) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            setN(Math.round(value * eased));
            if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [active, value, duration]);

    return <>{formatCount(n)}</>;
}

/**
 * A number that counts up the first time it scrolls into view.
 * Shows "..." while loading. The span stays in place, so the observer keeps working.
 */
export default function Counter({ value, loading }: { value?: number; loading?: boolean }) {
    const { ref, inView } = useInView<HTMLSpanElement>();
    return (
        <span ref={ref} className="tabular-nums">
            {!loading && value !== undefined ? <CountUp value={value} active={inView} /> : '...'}
        </span>
    );
}
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/hooks/use-in-view';
import { cn } from '@/lib/utils';

/**
 * Moves its child slightly as the page scrolls, for depth.
 * speed 0.1 is subtle; keep it under 0.2. Only this component re-renders on scroll.
 */
export default function Parallax({
    children,
    speed = 0.1,
    className,
}: {
    children: ReactNode;
    speed?: number;
    className?: string;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [y, setY] = useState(0);

    useEffect(() => {
        if (prefersReducedMotion()) return;
        let frame = 0;
        const update = () => {
            frame = 0;
            const el = ref.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            const offsetFromCentre = r.top + r.height / 2 - window.innerHeight / 2;
            setY(-offsetFromCentre * speed);
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        return () => {
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, [speed]);

    return (
        <div ref={ref} className={cn('will-change-transform', className)} style={{ transform: `translateY(${y}px)` }}>
            {children}
        </div>
    );
}
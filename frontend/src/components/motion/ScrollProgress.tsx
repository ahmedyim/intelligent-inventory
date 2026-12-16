import { useEffect, useState } from 'react';

/** A thin orange bar at the top of the page that fills as the visitor scrolls. */
export default function ScrollProgress() {
    const [progress, setProgress] = useState(0);

    useEffect(() => {
        let frame = 0;
        const update = () => {
            frame = 0;
            const el = document.documentElement;
            const max = el.scrollHeight - el.clientHeight;
            setProgress(max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0);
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
    }, []);

    return (
        <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1">
            <div className="h-full origin-left bg-orange-600" style={{ width: `${progress}%` }} />
        </div>
    );
}
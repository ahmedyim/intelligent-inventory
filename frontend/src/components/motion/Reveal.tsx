import type { ReactNode } from 'react';
import { useInView } from '@/hooks/use-in-view';
import { cn } from '@/lib/utils';

type Direction = 'up' | 'left' | 'right' | 'scale';

const HIDDEN: Record<Direction, string> = {
    up: 'translate-y-8',
    left: '-translate-x-8',
    right: 'translate-x-8',
    scale: 'scale-95',
};

/** Fades and slides its children in the first time they scroll into view. */
export default function Reveal({
    children,
    delay = 0,
    direction = 'up',
    className,
}: {
    children: ReactNode;
    delay?: number; // milliseconds, use it to stagger a list
    direction?: Direction;
    className?: string;
}) {
    const { ref, inView } = useInView<HTMLDivElement>();
    return (
        <div
            ref={ref}
            style={{ transitionDelay: `${delay}ms` }}
            className={cn(
                'transition-all duration-700 ease-out motion-reduce:transition-none',
                inView ? 'translate-x-0 translate-y-0 scale-100 opacity-100' : `opacity-0 ${HIDDEN[direction]}`,
                className
            )}
        >
            {children}
        </div>
    );
}
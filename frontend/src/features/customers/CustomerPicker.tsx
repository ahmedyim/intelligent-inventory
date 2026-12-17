import { useState } from 'react';
import { Search, UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useGetCustomersQuery } from '@/features/customers/customersApi';
import { canBuyOnCredit, creditLeft, toCreditInfo, type CreditInfo } from '../sales/creditRules';

interface Props {
    selected: CreditInfo | null;
    onSelect: (c: CreditInfo | null) => void;
}

// One line that says what the customer can do on credit
function creditText(c: CreditInfo | null): string {
    if (!c) return 'Cash only, pays in full';
    if (!canBuyOnCredit(c)) return 'Cash only';
    return `Credit: ${formatMoney(creditLeft(c))} left`;
}

export default function CustomerPicker({ selected, onSelect }: Props) {
    const [open, setOpen] = useState(false);
    const [term, setTerm] = useState('');
    const debounced = useDebouncedValue(term, 250).trim();

    // Only fetch while the list is open, so the sale screen stays quiet otherwise
    const { data, isFetching } = useGetCustomersQuery(
        { search: debounced || undefined, status: 'active', sort: 'name', limit: 8 },
        { skip: !open }
    );

    const pick = (c: CreditInfo | null) => {
        onSelect(c);
        setOpen(false);
        setTerm('');
    };

    return (
        <div className="space-y-2 border-b p-3">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="flex w-full items-center gap-3 rounded-lg border bg-white p-2.5 text-left hover:border-orange-300"
            >
                <UserRound className="h-5 w-5 shrink-0 text-zinc-500" />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{selected?.name ?? 'Walk-in customer'}</span>
                    <span className="block truncate text-xs text-muted-foreground">{creditText(selected)}</span>
                </span>
                <span className="text-xs font-medium text-orange-700">{open ? 'Close' : 'Change'}</span>
            </button>

            {open && (
                <div className="space-y-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                        <Input
                            type="search"
                            autoFocus
                            aria-label="Search customers"
                            placeholder="Search by name or phone"
                            value={term}
                            onChange={(e) => setTerm(e.target.value)}
                            className="pl-9"
                        />
                    </div>

                    <div className="max-h-56 space-y-1 overflow-y-auto">
                        {/* Walk-in is always first and is never on credit */}
                        <Option
                            name="Walk-in customer"
                            detail="Cash only, pays in full"
                            active={!selected}
                            onClick={() => pick(null)}
                        />

                        {isFetching && !data && (
                            <div className="space-y-1">
                                <Skeleton className="h-12 w-full" />
                                <Skeleton className="h-12 w-full" />
                            </div>
                        )}

                        {(data?.items ?? []).map((c) => {
                            const info = toCreditInfo(c);
                            return (
                                <Option
                                    key={info.id}
                                    name={info.name}
                                    detail={[info.phone, creditText(info)].filter(Boolean).join(' · ')}
                                    active={selected?.id === info.id}
                                    onClick={() => pick(info)}
                                />
                            );
                        })}

                        {data && data.items.length === 0 && (
                            <p className="p-3 text-center text-sm text-muted-foreground">No customer matches "{debounced}".</p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function Option({ name, detail, active, onClick }: { name: string; detail: string; active: boolean; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                'flex w-full flex-col rounded-md border bg-white px-3 py-2 text-left text-sm hover:border-orange-300',
                active && 'border-orange-400 bg-orange-50'
            )}
        >
            <span className="font-medium">{name}</span>
            <span className="text-xs text-muted-foreground">{detail}</span>
        </button>
    );
}

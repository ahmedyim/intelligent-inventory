import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Clock, Hourglass, Plus, Search, Users, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PageHeader from '@/components/PageHeader';
import StatCard from '@/components/StatCard';
import Pagination from '@/components/Pagination';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatCount, formatMoney, formatMoneyCompact } from '@/lib/format';
import { formatDay } from '@/lib/sales';
import { cn } from '@/lib/utils';
import type { CustomerListItem } from '@/types';
import CustomerFormDialog from './CustomerFormDialog';
import { useGetCustomersQuery, useGetCustomerSummaryQuery, type CustomersQuery } from './customersApi';
import ReceivePaymentDialog from './ReceivePaymentDialog';

type DebtFilter = 'all' | 'debt' | 'overdue';
type StatusFilter = NonNullable<CustomersQuery['status']>;

const PAGE_SIZES = [10, 20, 50, 100];
const BUCKET_STYLE: Record<string, string> = {
    current: 'bg-emerald-50 text-emerald-700',
    d1_30: 'bg-amber-50 text-amber-700',
    d31_60: 'bg-orange-50 text-orange-700',
    d61_90: 'bg-red-50 text-red-700',
    d90_plus: 'bg-rose-100 text-rose-800',
};

function Chips<T extends string>({
    label, value, onChange, options,
}: {
    label: string;
    value: T;
    onChange: (v: T) => void;
    options: { value: T; label: string }[];
}) {
    return (
        <div role="group" aria-label={label} className="inline-flex rounded-lg border bg-white p-1">
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    aria-pressed={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={cn(
                        'rounded-md px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400',
                        value === o.value ? 'bg-orange-600 text-white' : 'text-zinc-600 hover:bg-orange-50'
                    )}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

export default function CustomersPage() {
    const location = useLocation();
    const basePath = location.pathname.replace(/\/+$/, ''); // "/super-admin/customers"

    const [page, setPage] = useState(0);
    const [pageSize, setPageSize] = useState(20);
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState<StatusFilter>('active');
    const [debt, setDebt] = useState<DebtFilter>('all');
    const [sort, setSort] = useState<NonNullable<CustomersQuery['sort']>>('name');

    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<CustomerListItem | null>(null);
    const [paying, setPaying] = useState<CustomerListItem | null>(null);

    const debouncedSearch = useDebouncedValue(search, 300);
    const query = debouncedSearch.trim();

    // go back to page 1 when the search text that is actually SENT changes
    const [lastQuery, setLastQuery] = useState(query);
    if (lastQuery !== query) {
        setLastQuery(query);
        setPage(0);
    }

    const { data, isLoading, isFetching, isError, refetch } = useGetCustomersQuery({
        skip: page * pageSize,
        limit: pageSize,
        search: query || undefined,
        status,
        has_debt: debt !== 'all' || undefined,
        overdue: debt === 'overdue' || undefined,
        sort,
    });
    const { data: summary, isLoading: summaryLoading } = useGetCustomerSummaryQuery();

    const items = data?.items ?? [];
    const total = data?.total ?? 0;
    const searching = query !== '';
    const money = (n?: number) => (summary && n !== undefined ? formatMoney(n) : '-');
    const short = (n?: number) => (summary && n !== undefined ? formatMoneyCompact(n) : '-');

    const reset = (fn: () => void) => {
        fn();
        setPage(0);
    };

    return (
        <div className="space-y-4">
            <PageHeader
                title="Customers"
                description="Credit, balances and payments"
                action={
                    <Button
                        onClick={() => { setEditing(null); setFormOpen(true); }}
                        className="bg-orange-600 hover:bg-orange-700"
                    >
                        <Plus className="mr-2 h-4 w-4" /> Register customer
                    </Button>
                }
            />

            <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <StatCard
                    title="Total owed"
                    value={money(summary?.total_outstanding)}
                    compactValue={short(summary?.total_outstanding)}
                    icon={Hourglass}
                    tone="amber"
                    loading={summaryLoading}
                />
                <StatCard
                    title="Overdue"
                    value={money(summary?.overdue_amount)}
                    compactValue={short(summary?.overdue_amount)}
                    icon={Clock}
                    tone="rose"
                    loading={summaryLoading}
                    hint={summary ? `${summary.overdue_customers} ${summary.overdue_customers === 1 ? 'customer' : 'customers'}` : undefined}
                />
                <StatCard
                    title="Customers owing"
                    value={summary ? formatCount(summary.debtors) : '-'}
                    icon={Wallet}
                    tone="sky"
                    loading={summaryLoading}
                />
                <StatCard
                    title="Active customers"
                    value={summary ? formatCount(summary.customers) : '-'}
                    icon={Users}
                    tone="emerald"
                    loading={summaryLoading}
                />
            </section>

            {summary && summary.total_outstanding > 0 && (
                <Card className="gap-0 py-0">
                    <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
                        {summary.aging.map((b) => (
                            <div key={b.key} className={cn('rounded-md px-3 py-2', BUCKET_STYLE[b.key])}>
                                <p className="text-xs font-medium">{b.label}</p>
                                <p className="text-sm font-semibold tabular-nums">{formatMoney(b.amount)}</p>
                                <p className="text-xs opacity-80">{b.count} {b.count === 1 ? 'sale' : 'sales'}</p>
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            <div className="flex flex-wrap items-center gap-3">
                <div className="relative w-full max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <Input
                        type="search"
                        aria-label="Search customers"
                        placeholder="Search by name or phone"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-9"
                    />
                </div>

                <Chips
                    label="Debt"
                    value={debt}
                    onChange={(v) => reset(() => setDebt(v))}
                    options={[
                        { value: 'all', label: 'All' },
                        { value: 'debt', label: 'Owing' },
                        { value: 'overdue', label: 'Overdue' },
                    ]}
                />
                <Chips
                    label="Status"
                    value={status}
                    onChange={(v) => reset(() => setStatus(v))}
                    options={[
                        { value: 'active', label: 'Active' },
                        { value: 'inactive', label: 'Inactive' },
                        { value: 'all', label: 'Both' },
                    ]}
                />

                <label className="flex items-center gap-2 text-sm text-zinc-600">
                    Sort
                    <select
                        value={sort}
                        onChange={(e) => reset(() => setSort(e.target.value as typeof sort))}
                        className="h-9 rounded-md border bg-white px-2 text-sm"
                    >
                        <option value="name">Name</option>
                        <option value="debt">Highest debt</option>
                        <option value="overdue">Most overdue</option>
                        <option value="newest">Newest</option>
                    </select>
                </label>
            </div>

            <Card className="gap-0 py-0">
                <CardContent className="p-0">
                    {isError ? (
                        <div className="p-6 text-center">
                            <p className="mb-3 text-sm text-muted-foreground">Could not load customers.</p>
                            <Button variant="outline" onClick={() => refetch()}>Try again</Button>
                        </div>
                    ) : isLoading ? (
                        <div className="space-y-2 p-4">
                            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                        </div>
                    ) : items.length === 0 ? (
                        <div className="p-8 text-center text-sm text-muted-foreground">
                            {searching ? `No customers match "${query}".` : debt !== 'all' ? 'No customers match this filter.' : 'No customers yet. Register your first customer.'}
                        </div>
                    ) : (
                        <div className={cn('overflow-x-auto', isFetching && 'opacity-60')}>
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Customer</TableHead>
                                        <TableHead className="text-right">Credit limit</TableHead>
                                        <TableHead className="text-right">Owes</TableHead>
                                        <TableHead className="text-right">Overdue</TableHead>
                                        <TableHead className="text-right">Available</TableHead>
                                        <TableHead>Oldest due</TableHead>
                                        <TableHead className="w-44" />
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {items.map((c) => (
                                        <TableRow key={c.id} className={cn(!c.is_active && 'text-muted-foreground')}>
                                            <TableCell>
                                                <Link to={`${basePath}/${c.id}`} className="font-medium hover:text-orange-600">
                                                    {c.name}
                                                </Link>
                                                <p className="text-xs text-muted-foreground">
                                                    {c.phone ?? 'No phone'}
                                                    {!c.is_active && ' · Inactive'}
                                                </p>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">{formatMoney(c.credit_limit)}</TableCell>
                                            <TableCell className={cn('text-right font-medium tabular-nums', c.outstanding > 0 && 'text-amber-700')}>
                                                {c.outstanding > 0 ? formatMoney(c.outstanding) : '-'}
                                                {c.open_sales > 0 && (
                                                    <span className="block text-xs font-normal text-muted-foreground">
                                                        {c.open_sales} {c.open_sales === 1 ? 'sale' : 'sales'}
                                                    </span>
                                                )}
                                            </TableCell>
                                            <TableCell className={cn('text-right tabular-nums', c.overdue_amount > 0 && 'font-medium text-red-700')}>
                                                {c.overdue_amount > 0 ? formatMoney(c.overdue_amount) : '-'}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">
                                                {c.credit_limit > 0 ? formatMoney(c.available_credit) : '-'}
                                            </TableCell>
                                            <TableCell className="text-sm">{c.oldest_due_date ? formatDay(c.oldest_due_date) : '-'}</TableCell>
                                            <TableCell>
                                                <div className="flex items-center justify-end gap-2">
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={c.outstanding <= 0}
                                                        onClick={() => setPaying(c)}
                                                    >
                                                        Receive payment
                                                    </Button>
                                                    <Button asChild size="sm" variant="ghost">
                                                        <Link to={`${basePath}/${c.id}`}>View</Link>
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </CardContent>
            </Card>

            {total > 0 && (
                <Pagination
                    page={page}
                    pageSize={pageSize}
                    total={total}
                    pageSizes={PAGE_SIZES}
                    onPageChange={setPage}
                    onPageSizeChange={(s) => { setPageSize(s); setPage(0); }}
                />
            )}

            <CustomerFormDialog open={formOpen} onOpenChange={setFormOpen} customer={editing} />
            <ReceivePaymentDialog
                open={paying !== null}
                onOpenChange={(o) => !o && setPaying(null)}
                customer={paying}
            />
        </div>
    );
}
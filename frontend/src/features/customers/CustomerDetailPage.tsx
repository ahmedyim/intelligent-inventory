import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, Banknote, Clock, Hourglass, Pencil, PiggyBank } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PageHeader from '@/components/PageHeader';
import StatCard from '@/components/StatCard';
import { formatDateTime, formatMoney } from '@/lib/format';
import { formatDay } from '@/lib/sales';
import { cn } from '@/lib/utils';
import CustomerFormDialog from './CustomerFormDialog';
import {
    useGetCustomerOpenSalesQuery, useGetCustomerQuery, useGetCustomerStatementQuery,
} from './customersApi';
import ReceivePaymentDialog from './ReceivePaymentDialog';

const pad = (n: number) => String(n).padStart(2, '0');
const localISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

type Tab = 'open' | 'statement';

export default function CustomerDetailPage() {
    const { id = '' } = useParams();
    const location = useLocation();
    const listPath = location.pathname.replace(/\/[^/]+\/?$/, '');      // ".../customers"
    const salesPath = `${location.pathname.split('/customers')[0]}/sales`; // ".../sales"

    const [tab, setTab] = useState<Tab>('open');
    const [editOpen, setEditOpen] = useState(false);
    const [payOpen, setPayOpen] = useState(false);

    const [from, setFrom] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() - 90);
        return localISO(d);
    });
    const [to, setTo] = useState(() => localISO(new Date()));

    const { data: c, isLoading, isError, refetch } = useGetCustomerQuery(id, { skip: !id });
    const { data: openSales = [], isLoading: openLoading } = useGetCustomerOpenSalesQuery(id, { skip: !id });
    const { data: statement, isFetching: statementLoading } = useGetCustomerStatementQuery(
        { id, date_from: from || undefined, date_to: to || undefined },
        { skip: !id || tab !== 'statement' }
    );

    if (isError) {
        return (
            <div className="space-y-4">
                <PageHeader title="Customer" />
                <div className="rounded-md border bg-white p-6 text-center">
                    <p className="mb-3 text-sm text-muted-foreground">Could not load this customer.</p>
                    <Button variant="outline" onClick={() => refetch()}>Try again</Button>
                </div>
            </div>
        );
    }

    const usage = c && c.credit_limit > 0 ? Math.min(100, (c.outstanding / c.credit_limit) * 100) : 0;

    return (
        <div className="space-y-4">
            <Link to={listPath} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-orange-600">
                <ArrowLeft className="h-4 w-4" /> All customers
            </Link>

            <PageHeader
                title={c?.name ?? 'Customer'}
                description={c ? `${c.phone ?? 'No phone'}${c.is_active ? '' : ' · Inactive'}` : undefined}
                action={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" onClick={() => setEditOpen(true)} disabled={!c}>
                            <Pencil className="mr-2 h-4 w-4" /> Edit
                        </Button>
                        <Button
                            onClick={() => setPayOpen(true)}
                            disabled={!c || c.outstanding <= 0}
                            className="bg-orange-600 hover:bg-orange-700"
                        >
                            <Banknote className="mr-2 h-4 w-4" /> Receive payment
                        </Button>
                    </div>
                }
            />

            <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <StatCard title="Owes" value={c ? formatMoney(c.outstanding) : '-'} icon={Hourglass} tone="amber"
                    loading={isLoading} hint={c ? `${c.open_sales} unpaid ${c.open_sales === 1 ? 'sale' : 'sales'}` : undefined} />
                <StatCard title="Overdue" value={c ? formatMoney(c.overdue_amount) : '-'} icon={Clock} tone="rose"
                    loading={isLoading} hint={c?.oldest_due_date ? `Oldest due ${formatDay(c.oldest_due_date)}` : undefined} />
                <StatCard title="Credit limit" value={c ? formatMoney(c.credit_limit) : '-'} icon={Banknote} tone="sky"
                    loading={isLoading} hint={c ? `${formatMoney(c.available_credit)} available` : undefined} />
                <StatCard title="Total purchases" value={c ? formatMoney(c.lifetime_sales) : '-'} icon={PiggyBank} tone="emerald"
                    loading={isLoading} hint={c ? `${c.sales_count} ${c.sales_count === 1 ? 'sale' : 'sales'}` : undefined} />
            </section>

            {c && (
                <Card className="gap-0 py-0">
                    <div className="p-4">
                        <div className="mb-2 flex items-center justify-between text-sm">
                            <span className="font-medium">Credit used</span>
                            <span className="text-muted-foreground">
                                {c.credit_limit > 0
                                    ? `${formatMoney(c.outstanding)} of ${formatMoney(c.credit_limit)}`
                                    : 'No credit allowed'}
                            </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                            <div
                                className={cn('h-full rounded-full', usage >= 90 ? 'bg-red-500' : usage >= 70 ? 'bg-amber-500' : 'bg-emerald-500')}
                                style={{ width: `${usage}%` }}
                            />
                        </div>
                    </div>
                </Card>
            )}

            <div role="group" aria-label="Section" className="inline-flex rounded-lg border bg-white p-1">
                {([['open', 'Unpaid sales'], ['statement', 'Statement']] as const).map(([value, label]) => (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={tab === value}
                        onClick={() => setTab(value)}
                        className={cn(
                            'rounded-md px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400',
                            tab === value ? 'bg-orange-600 text-white' : 'text-zinc-600 hover:bg-orange-50'
                        )}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {tab === 'open' && (
                <Card className="gap-0 py-0">
                    <CardContent className="p-0">
                        {openLoading ? (
                            <div className="space-y-2 p-4">
                                {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
                            </div>
                        ) : openSales.length === 0 ? (
                            <p className="p-8 text-center text-sm text-muted-foreground">This customer owes nothing.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Sale</TableHead>
                                            <TableHead>Branch</TableHead>
                                            <TableHead>Due date</TableHead>
                                            <TableHead className="text-right">Total</TableHead>
                                            <TableHead className="text-right">Paid</TableHead>
                                            <TableHead className="text-right">Balance</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {openSales.map((s) => (
                                            <TableRow key={s.id}>
                                                <TableCell>
                                                    <Link to={`${salesPath}/${s.id}`} className="font-mono text-sm font-medium hover:text-orange-600">
                                                        {s.sale_number}
                                                    </Link>
                                                    <p className="text-xs text-muted-foreground">{formatDateTime(s.created_at)}</p>
                                                </TableCell>
                                                <TableCell className="text-sm">{s.branch_name ?? '-'}</TableCell>
                                                <TableCell className="text-sm">
                                                    {s.due_date ? formatDay(s.due_date) : '-'}
                                                    {s.overdue && (
                                                        <span className="ml-2 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                                                            {s.days_overdue} {s.days_overdue === 1 ? 'day' : 'days'} late
                                                        </span>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right tabular-nums">{formatMoney(s.total)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{formatMoney(s.amount_paid)}</TableCell>
                                                <TableCell className="text-right font-medium tabular-nums text-amber-700">
                                                    {formatMoney(s.balance_due)}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {tab === 'statement' && (
                <>
                    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Statement period">
                        <Input type="date" aria-label="From date" value={from} max={to || undefined}
                            onChange={(e) => setFrom(e.target.value)} className="w-40" />
                        <span className="text-sm text-muted-foreground">to</span>
                        <Input type="date" aria-label="To date" value={to} min={from || undefined}
                            onChange={(e) => setTo(e.target.value)} className="w-40" />
                    </div>

                    <Card className="gap-0 py-0">
                        <CardContent className="p-0">
                            {statementLoading && !statement ? (
                                <div className="space-y-2 p-4">
                                    {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
                                </div>
                            ) : !statement ? null : (
                                <div className={cn('overflow-x-auto', statementLoading && 'opacity-60')}>
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Date</TableHead>
                                                <TableHead>Description</TableHead>
                                                <TableHead className="text-right">Debit</TableHead>
                                                <TableHead className="text-right">Credit</TableHead>
                                                <TableHead className="text-right">Balance</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            <TableRow className="bg-zinc-50 text-muted-foreground">
                                                <TableCell colSpan={4} className="text-sm">Opening balance</TableCell>
                                                <TableCell className="text-right tabular-nums">{formatMoney(statement.opening_balance)}</TableCell>
                                            </TableRow>
                                            {statement.entries.length === 0 && (
                                                <TableRow>
                                                    <TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                                                        No activity in this period.
                                                    </TableCell>
                                                </TableRow>
                                            )}
                                            {statement.entries.map((e, i) => (
                                                <TableRow key={`${e.sale_id}-${e.type}-${i}`}>
                                                    <TableCell className="whitespace-nowrap text-sm">{formatDateTime(e.date)}</TableCell>
                                                    <TableCell className="text-sm">
                                                        <Link to={`${salesPath}/${e.sale_id}`} className="hover:text-orange-600">{e.description}</Link>
                                                    </TableCell>
                                                    <TableCell className="text-right tabular-nums text-red-700">
                                                        {e.debit > 0 ? formatMoney(e.debit) : ''}
                                                    </TableCell>
                                                    <TableCell className="text-right tabular-nums text-emerald-700">
                                                        {e.credit > 0 ? formatMoney(e.credit) : ''}
                                                    </TableCell>
                                                    <TableCell className="text-right font-medium tabular-nums">{formatMoney(e.balance)}</TableCell>
                                                </TableRow>
                                            ))}
                                            <TableRow className="bg-zinc-50 font-medium">
                                                <TableCell colSpan={2}>Closing balance</TableCell>
                                                <TableCell className="text-right tabular-nums">{formatMoney(statement.total_debit)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{formatMoney(statement.total_credit)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{formatMoney(statement.closing_balance)}</TableCell>
                                            </TableRow>
                                        </TableBody>
                                    </Table>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                    <p className="text-xs text-muted-foreground">
                        Debit adds to what the customer owes (a sale or a refund). Credit reduces it (a payment or a voided sale).
                    </p>
                </>
            )}

            <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} customer={c ?? null} />
            <ReceivePaymentDialog open={payOpen} onOpenChange={setPayOpen} customer={c ?? null} />
        </div>
    );
}
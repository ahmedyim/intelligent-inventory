import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { errorMessage } from '@/lib/api-error';
import { formatMoney } from '@/lib/format';
import type { CustomerPaymentResult } from '@/types';
import { useGetActivePaymentMethodsQuery, useReceiveCustomerPaymentMutation } from './customersApi';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    customer: { id: string; name: string; outstanding: number } | null;
}

export default function ReceivePaymentDialog({ open, onOpenChange, customer }: Props) {
    const { data: methods = [] } = useGetActivePaymentMethodsQuery();
    const [receive, { isLoading }] = useReceiveCustomerPaymentMutation();

    const [methodId, setMethodId] = useState('');
    const [amount, setAmount] = useState('');
    const [reference, setReference] = useState('');
    const [note, setNote] = useState('');
    const [result, setResult] = useState<CustomerPaymentResult | null>(null);

    useEffect(() => {
        if (!open || !customer) return;
        setAmount(String(customer.outstanding));
        setReference('');
        setNote('');
        setResult(null);
        setMethodId('');
    }, [open, customer]);

    // preselect the first method (cash is first in the seed data)
    useEffect(() => {
        if (open && !methodId && methods.length > 0) setMethodId(methods[0].id);
    }, [open, methodId, methods]);

    const method = methods.find((m) => m.id === methodId);

    const submit = async () => {
        if (!customer) return;
        const amt = Math.round(Number(amount) * 100) / 100;
        if (!methodId) return toast.error('Choose a payment method.');
        if (!(amt > 0)) return toast.error('Enter an amount greater than 0.');
        if (amt > customer.outstanding + 0.001) {
            return toast.error(`The customer owes only ${formatMoney(customer.outstanding)}.`);
        }
        if (method?.requires_reference && !reference.trim()) {
            return toast.error(`Enter the transaction reference for ${method.name}.`);
        }
        try {
            const r = await receive({
                id: customer.id,
                body: {
                    payment_method_id: methodId,
                    amount: amt,
                    reference: reference.trim() || null,
                    note: note.trim() || null,
                },
            }).unwrap();
            setResult(r);
            toast.success(`Received ${formatMoney(r.amount)}`);
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Receive payment{customer ? `: ${customer.name}` : ''}</DialogTitle>
                </DialogHeader>

                {result ? (
                    <div className="space-y-3 text-sm">
                        <p>
                            Received <b>{formatMoney(result.amount)}</b>. The customer now owes{' '}
                            <b>{formatMoney(result.outstanding_after)}</b>.
                        </p>
                        <ul className="divide-y rounded-md border">
                            {result.allocations.map((a) => (
                                <li key={a.sale_id} className="flex items-center justify-between px-3 py-2">
                                    <span className="font-mono text-xs">{a.sale_number}</span>
                                    <span className="tabular-nums">
                                        {formatMoney(a.applied)}
                                        <span className="ml-2 text-xs text-muted-foreground">
                                            {a.balance_after > 0 ? `${formatMoney(a.balance_after)} left` : 'paid in full'}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : (
                    customer && (
                        <div className="space-y-3">
                            <p className="text-sm text-muted-foreground">
                                Owes <b className="text-foreground">{formatMoney(customer.outstanding)}</b>. The payment is applied to
                                the oldest due sale first.
                            </p>

                            <div className="space-y-1.5">
                                <Label htmlFor="pay-method">Payment method</Label>
                                <select
                                    id="pay-method"
                                    value={methodId}
                                    onChange={(e) => setMethodId(e.target.value)}
                                    className="h-9 w-full rounded-md border bg-white px-3 text-sm"
                                >
                                    {methods.map((m) => (
                                        <option key={m.id} value={m.id}>{m.name}</option>
                                    ))}
                                </select>
                                {method?.account_number && (
                                    <p className="text-xs text-muted-foreground">
                                        Account {method.account_number}
                                        {method.account_name ? ` (${method.account_name})` : ''}
                                    </p>
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="pay-amount">Amount</Label>
                                <div className="flex gap-2">
                                    <Input
                                        id="pay-amount"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={amount}
                                        onChange={(e) => setAmount(e.target.value)}
                                    />
                                    <Button type="button" variant="outline" onClick={() => setAmount(String(customer.outstanding))}>
                                        Pay all
                                    </Button>
                                </div>
                            </div>

                            {method?.requires_reference && (
                                <div className="space-y-1.5">
                                    <Label htmlFor="pay-ref">Transaction reference</Label>
                                    <Input
                                        id="pay-ref"
                                        placeholder="From the SMS or receipt"
                                        value={reference}
                                        onChange={(e) => setReference(e.target.value)}
                                        maxLength={100}
                                    />
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <Label htmlFor="pay-note">Note (optional)</Label>
                                <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
                            </div>
                        </div>
                    )
                )}

                <DialogFooter>
                    {result ? (
                        <Button onClick={() => onOpenChange(false)} className="bg-orange-600 hover:bg-orange-700">
                            Done
                        </Button>
                    ) : (
                        <>
                            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
                                Cancel
                            </Button>
                            <Button onClick={submit} disabled={isLoading} className="bg-orange-600 hover:bg-orange-700">
                                {isLoading ? 'Saving...' : 'Receive payment'}
                            </Button>
                        </>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
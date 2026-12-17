import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { errorMessage } from '@/lib/api-error';
import type { CustomerListItem } from '@/types';
import { useCreateCustomerMutation, useUpdateCustomerMutation } from './customersApi';
import { useCanManageCredit } from './useCanManageCredit';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** null = register a new customer */
    customer: CustomerListItem | null;
    onSaved?: (id: string) => void;
}

export default function CustomerFormDialog({ open, onOpenChange, customer, onSaved }: Props) {
    const canManage = useCanManageCredit();
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [limit, setLimit] = useState('0');
    const [active, setActive] = useState(true);

    const [createCustomer, { isLoading: creating }] = useCreateCustomerMutation();
    const [updateCustomer, { isLoading: updating }] = useUpdateCustomerMutation();
    const saving = creating || updating;

    useEffect(() => {
        if (!open) return;
        setName(customer?.name ?? '');
        setPhone(customer?.phone ?? '');
        setLimit(String(customer?.credit_limit ?? 0));
        setActive(customer?.is_active ?? true);
    }, [open, customer]);

    const submit = async () => {
        const cleanName = name.trim();
        const creditLimit = Number(limit || 0);
        if (!cleanName) return toast.error('Name is required.');
        if (Number.isNaN(creditLimit) || creditLimit < 0) return toast.error('Enter a valid credit limit.');

        try {
            if (customer) {
                await updateCustomer({
                    id: customer.id,
                    body: {
                        name: cleanName,
                        phone: phone.trim() || null,
                        // the server refuses these from non-managers, so only managers send them
                        ...(canManage ? { credit_limit: creditLimit, is_active: active } : {}),
                    },
                }).unwrap();
                toast.success('Customer updated');
                onSaved?.(customer.id);
            } else {
                const created = await createCustomer({
                    name: cleanName,
                    phone: phone.trim() || null,
                    ...(canManage ? { credit_limit: creditLimit } : {}),
                }).unwrap();
                toast.success('Customer registered');
                onSaved?.(created.id);
            }
            onOpenChange(false);
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{customer ? 'Edit customer' : 'Register customer'}</DialogTitle>
                </DialogHeader>

                <div className="space-y-3">
                    <div className="space-y-1.5">
                        <Label htmlFor="cust-name">Name</Label>
                        <Input id="cust-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} />
                    </div>

                    <div className="space-y-1.5">
                        <Label htmlFor="cust-phone">Phone</Label>
                        <Input
                            id="cust-phone"
                            type="tel"
                            inputMode="tel"
                            placeholder="0911223344 or +251911223344"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            maxLength={30}
                        />
                    </div>

                    <div className="space-y-1.5">
                        <Label htmlFor="cust-limit">Credit limit</Label>
                        <Input
                            id="cust-limit"
                            type="number"
                            min="0"
                            step="0.01"
                            value={limit}
                            onChange={(e) => setLimit(e.target.value)}
                            disabled={!canManage}
                        />
                        <p className="text-xs text-muted-foreground">
                            {canManage
                                ? '0 means no credit: the customer must pay in full.'
                                : 'Only a manager can give credit. This customer starts at 0.'}
                        </p>
                    </div>

                    {customer && canManage && (
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                            Active (an inactive customer cannot buy on credit, but can still pay a debt)
                        </label>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving} className="bg-orange-600 hover:bg-orange-700">
                        {saving ? 'Saving...' : customer ? 'Save changes' : 'Register'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
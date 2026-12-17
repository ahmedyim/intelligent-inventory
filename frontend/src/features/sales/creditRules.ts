import type { CustomerListItem } from '@/types';

// The customer details the sale screen needs
export interface CreditInfo {
    id: string;
    name: string;
    phone: string | null;
    is_active: boolean;
    credit_limit: number; // 0 means no credit
    outstanding: number;  // what they already owe
}

type Raw = Record<string, unknown>;

// Returns the first key that has a value, so both naming styles work
function pick(r: Raw, ...keys: string[]): unknown {
    for (const k of keys) {
        if (r[k] !== undefined && r[k] !== null) return r[k];
    }
    return undefined;
}

export function toCreditInfo(c: CustomerListItem): CreditInfo {
    const r = c as unknown as Raw;
    const active = pick(r, 'is_active', 'isActive');

    return {
        id: String(r.id),
        name: String(r.name ?? ''),
        phone: (pick(r, 'phone') as string | undefined) ?? null,
        // a missing flag counts as active; only an explicit false blocks credit
        is_active: active === undefined ? true : Boolean(active),
        credit_limit: Number(pick(r, 'credit_limit', 'creditLimit') ?? 0) || 0,
        outstanding: Number(pick(r, 'outstanding', 'balance_due', 'balanceDue') ?? 0) || 0,
    };
}

// Credit is allowed only for active customers with a limit above zero
export function canBuyOnCredit(c: CreditInfo): boolean {
    return c.is_active && c.credit_limit > 0;
}

// How much more they can owe right now
export function creditLeft(c: CreditInfo): number {
    if (!canBuyOnCredit(c)) return 0;
    return Math.max(0, c.credit_limit - c.outstanding);
}
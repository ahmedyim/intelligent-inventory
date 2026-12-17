export interface CustomerListItem {
    id: string;
    name: string;
    phone: string | null;
    credit_limit: number;
    is_active: boolean;
    created_at: string;
    outstanding: number;
    overdue_amount: number;
    open_sales: number;
    oldest_due_date: string | null;
    available_credit: number;
}

export interface CustomerDetail extends CustomerListItem {
    lifetime_sales: number;
    sales_count: number;
}

export interface CustomerList {
    items: CustomerListItem[];
    total: number;
    skip: number;
    limit: number;
}

export interface AgingBucket {
    key: 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus';
    label: string;
    amount: number;
    count: number;
}

export interface CustomerSummary {
    customers: number;
    debtors: number;
    total_outstanding: number;
    overdue_amount: number;
    overdue_customers: number;
    aging: AgingBucket[];
}

export interface CustomerOpenSale {
    id: string;
    sale_number: string;
    created_at: string;
    branch_name: string | null;
    due_date: string | null;
    total: number;
    amount_paid: number;
    balance_due: number;
    overdue: boolean;
    days_overdue: number;
}

export interface StatementEntry {
    date: string;
    type: 'sale' | 'payment' | 'refund' | 'void';
    sale_id: string;
    reference: string;
    description: string;
    debit: number;
    credit: number;
    balance: number;
}

export interface CustomerStatement {
    customer_id: string;
    date_from: string | null;
    date_to: string | null;
    opening_balance: number;
    closing_balance: number;
    total_debit: number;
    total_credit: number;
    entries: StatementEntry[];
}

export interface PaymentMethodOption {
    id: string;
    code: string;
    name: string;
    type: string;
    account_number: string | null;
    account_name: string | null;
    requires_reference: boolean;
    is_active: boolean;
}

export interface CustomerPaymentResult {
    amount: number;
    outstanding_after: number;
    allocations: { sale_id: string; sale_number: string; applied: number; balance_after: number }[];
}
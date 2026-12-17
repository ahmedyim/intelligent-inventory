import { baseApi } from '@/app/baseApi';
import type {
    CustomerDetail, CustomerList, CustomerListItem, CustomerOpenSale, CustomerPaymentResult,
    CustomerStatement, CustomerSummary, PaymentMethodOption,
} from '@/types';

export interface CustomersQuery {
    skip?: number;
    limit?: number;
    search?: string;
    status?: 'active' | 'inactive' | 'all';
    has_debt?: boolean;
    overdue?: boolean;
    sort?: 'name' | 'debt' | 'overdue' | 'newest';
}

export interface CustomerBody {
    name?: string;
    phone?: string | null;
    credit_limit?: number;
    is_active?: boolean;
}

export interface CustomerPaymentBody {
    payment_method_id: string;
    amount: number;
    reference?: string | null;
    note?: string | null;
}

const listTag = { type: 'Customer' as const, id: 'LIST' };
const summaryTag = { type: 'Customer' as const, id: 'SUMMARY' };
const reportTag = { type: 'Report' as const, id: 'SUMMARY' };

export const customersApi = baseApi.injectEndpoints({
    endpoints: (build) => ({
        getCustomers: build.query<CustomerList, CustomersQuery | void>({
            query: (params) => ({ url: '/customers', params: params ?? undefined }),
            providesTags: (result) =>
                result
                    ? [...result.items.map(({ id }) => ({ type: 'Customer' as const, id })), listTag]
                    : [listTag],
        }),

        getCustomerSummary: build.query<CustomerSummary, void>({
            query: () => '/customers/summary',
            providesTags: [summaryTag],
        }),

        getCustomer: build.query<CustomerDetail, string>({
            query: (id) => `/customers/${id}`,
            providesTags: (_r, _e, id) => [{ type: 'Customer', id }],
        }),

        getCustomerOpenSales: build.query<CustomerOpenSale[], string>({
            query: (id) => `/customers/${id}/sales`,
            providesTags: (_r, _e, id) => [{ type: 'Customer', id: `${id}-sales` }],
        }),

        getCustomerStatement: build.query<
            CustomerStatement,
            { id: string; date_from?: string; date_to?: string }
        >({
            query: ({ id, ...params }) => ({ url: `/customers/${id}/statement`, params }),
            providesTags: (_r, _e, { id }) => [{ type: 'Customer', id: `${id}-statement` }],
        }),

        createCustomer: build.mutation<CustomerListItem, CustomerBody>({
            query: (body) => ({ url: '/customers', method: 'POST', body }),
            invalidatesTags: [listTag, summaryTag],
        }),

        updateCustomer: build.mutation<CustomerListItem, { id: string; body: CustomerBody }>({
            query: ({ id, body }) => ({ url: `/customers/${id}`, method: 'PATCH', body }),
            invalidatesTags: (_r, _e, { id }) => [{ type: 'Customer', id }, listTag, summaryTag],
        }),

        receiveCustomerPayment: build.mutation<
            CustomerPaymentResult,
            { id: string; body: CustomerPaymentBody }
        >({
            query: ({ id, body }) => ({ url: `/customers/${id}/payments`, method: 'POST', body }),
            invalidatesTags: (_r, _e, { id }) => [
                { type: 'Customer', id },
                { type: 'Customer', id: `${id}-sales` },
                { type: 'Customer', id: `${id}-statement` },
                listTag,
                summaryTag,
                reportTag, // dashboard figures (collected, outstanding)
            ],
        }),

        // named differently from any payment-methods endpoint you may already have
        getActivePaymentMethods: build.query<PaymentMethodOption[], void>({
            query: () => '/payment-methods',
        }),
    }),
});

export const {
    useGetCustomersQuery,
    useGetCustomerSummaryQuery,
    useGetCustomerQuery,
    useGetCustomerOpenSalesQuery,
    useGetCustomerStatementQuery,
    useCreateCustomerMutation,
    useUpdateCustomerMutation,
    useReceiveCustomerPaymentMutation,
    useGetActivePaymentMethodsQuery,
} = customersApi;
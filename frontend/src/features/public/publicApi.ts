import { baseApi } from '@/app/baseApi';
import type {
  PublicBranch,
  PublicCategory,
  PublicProductList,
  PublicProductsQuery,
  PublicStats,
} from '@/types';

export interface ContactInput {
  name: string;
  email: string;
  message: string;
}

export interface TrendPoint {
  label: string; // e.g. "Mon" or "17 Dec"
  value: number; // sales total for that day
}

export interface SalesTrend {
  points: TrendPoint[]; // oldest first, one per day, zero-sales days included
}

export const publicApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    sendContact: build.mutation<void, ContactInput>({
      query: (body) => ({ url: '/public/contact', method: 'POST', body }),
    }),

    getPublicStats: build.query<PublicStats, void>({
      query: () => '/public/stats',
      keepUnusedDataFor: 300,
    }),

    getPublicSalesTrend: build.query<SalesTrend, { days?: number } | void>({
      query: (params) => ({ url: '/public/sales-trend', params: { days: 7, ...params } }),
      keepUnusedDataFor: 300,
    }),

    getPublicBranches: build.query<PublicBranch[], void>({
      query: () => '/public/branches',
      keepUnusedDataFor: 300,
    }),

    getPublicCategories: build.query<PublicCategory[], void>({
      query: () => '/public/categories',
      keepUnusedDataFor: 300,
    }),

    getPublicProducts: build.query<PublicProductList, PublicProductsQuery>({
      query: (params) => ({ url: '/public/products', params }),
      keepUnusedDataFor: 60,
    }),
  }),
});

export const {
  useSendContactMutation,
  useGetPublicStatsQuery,
  useGetPublicSalesTrendQuery,
  useGetPublicBranchesQuery,
  useGetPublicCategoriesQuery,
  useGetPublicProductsQuery,
} = publicApi;
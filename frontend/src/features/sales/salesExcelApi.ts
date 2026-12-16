import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { baseApi } from '@/app/baseApi';
import { saveBlob } from '@/lib/download';
import type { SaleImportResult } from '@/types';

export interface SalesExportParams {
    date_from?: string;
    date_to?: string;
    branch_id?: string;
    status?: string;
    payment_status?: string;
    payment_method?: string;
    created_by?: string;
    search?: string;
}

// With responseHandler: blob, an ERROR body also arrives as a Blob. Turn it back into JSON
// so errorMessage() can show the real message.
async function readBlobError(error: FetchBaseQueryError): Promise<FetchBaseQueryError> {
    if (error.data instanceof Blob) {
        try {
            return { ...error, data: JSON.parse(await error.data.text()) } as FetchBaseQueryError;
        } catch {
            /* not JSON: keep the original error */
        }
    }
    return error;
}

export const salesExcelApi = baseApi.injectEndpoints({
    endpoints: (build) => ({
        exportSales: build.mutation<null, SalesExportParams>({
            async queryFn(arg, _api, _extra, baseQuery) {
                const params = new URLSearchParams();
                Object.entries(arg).forEach(([k, v]) => {
                    if (v) params.set(k, String(v));
                });
                const res = await baseQuery({
                    url: `/sales/export?${params}`,
                    responseHandler: (r) => r.blob(),
                });
                if (res.error) return { error: await readBlobError(res.error) };
                saveBlob(res.data as Blob, `sales-${new Date().toISOString().slice(0, 10)}.xlsx`);
                return { data: null };
            },
        }),

        downloadSalesTemplate: build.mutation<null, void>({
            async queryFn(_arg, _api, _extra, baseQuery) {
                const res = await baseQuery({
                    url: '/sales/import-template',
                    responseHandler: (r) => r.blob(),
                });
                if (res.error) return { error: await readBlobError(res.error) };
                saveBlob(res.data as Blob, 'sales-template.xlsx');
                return { data: null };
            },
        }),

        // The page refreshes its own list after a real import (onImported), so no tags are needed here
        importSales: build.mutation<SaleImportResult, { file: File; dryRun: boolean; branchId: string }>({
            query: ({ file, dryRun, branchId }) => {
                const body = new FormData();
                body.append('file', file);
                body.append('dry_run', String(dryRun));
                body.append('branch_id', branchId);
                return { url: '/sales/import', method: 'POST', body };
            },
        }),
    }),
});

export const {
    useExportSalesMutation,
    useDownloadSalesTemplateMutation,
    useImportSalesMutation,
} = salesExcelApi;
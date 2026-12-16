import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
    Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { errorMessage } from '@/lib/api-error';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { SaleImportResult } from '@/types';
import { useDownloadSalesTemplateMutation, useImportSalesMutation } from './salesExcelApi';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    branches: { id: string; name: string }[];
    defaultBranchId?: string;
    /** called after a real import, so the page can reload its list */
    onImported?: () => void;
}

type Step = 'choose' | 'preview' | 'done';

const STATUS_STYLE: Record<string, string> = {
    ok: 'bg-emerald-50 text-emerald-700',
    created: 'bg-emerald-50 text-emerald-700',
    skipped: 'bg-zinc-100 text-zinc-600',
    error: 'bg-red-50 text-red-700',
};
const STATUS_LABEL: Record<string, string> = {
    ok: 'Ready', created: 'Imported', skipped: 'Skipped', error: 'Error',
};

export default function ImportSalesDialog({
    open, onOpenChange, branches, defaultBranchId, onImported,
}: Props) {
    const [step, setStep] = useState<Step>('choose');
    const [file, setFile] = useState<File | null>(null);
    const [branchId, setBranchId] = useState(defaultBranchId ?? '');
    const [result, setResult] = useState<SaleImportResult | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const [importSales, { isLoading }] = useImportSalesMutation();
    const [downloadTemplate, { isLoading: downloading }] = useDownloadSalesTemplateMutation();

    // preselect the branch the page is showing
    useEffect(() => {
        if (open) setBranchId((b) => b || defaultBranchId || '');
    }, [open, defaultBranchId]);

    const reset = () => {
        setStep('choose');
        setFile(null);
        setResult(null);
        setBranchId(defaultBranchId ?? '');
        if (inputRef.current) inputRef.current.value = '';
    };

    const handleOpenChange = (o: boolean) => {
        if (!o) reset();
        onOpenChange(o);
    };

    const run = async (dryRun: boolean) => {
        if (!file) return toast.error('Choose an Excel file first.');
        if (!branchId) return toast.error('Choose a branch.');
        try {
            const r = await importSales({ file, dryRun, branchId }).unwrap();
            setResult(r);
            setStep(dryRun ? 'preview' : 'done');
            if (!dryRun) {
                toast.success(`${r.created} sales imported`);
                onImported?.();
            }
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };

    const shownRows = !result
        ? []
        : step === 'done'
            ? result.rows.filter((r) => r.status !== 'created')
            : result.rows;

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Import sales history from Excel</DialogTitle>
                </DialogHeader>

                {step === 'choose' && (
                    <div className="space-y-4">
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                            This adds past sales to your reports and customer balances. It does <b>not</b> change stock.
                            Sales whose number already exists are skipped.
                        </div>

                        <div className="flex items-center justify-between gap-3 rounded-lg border bg-orange-50/50 p-3">
                            <div className="flex items-center gap-2 text-sm">
                                <FileSpreadsheet className="h-4 w-4 text-orange-600" />
                                One row per product line. Start from the template.
                            </div>
                            <Button variant="outline" size="sm" onClick={() => downloadTemplate()} disabled={downloading}>
                                <Download className="mr-2 h-4 w-4" /> Template
                            </Button>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="sales-file">Excel file (.xlsx, max 5 MB, 5000 lines)</Label>
                            <input
                                id="sales-file"
                                ref={inputRef}
                                type="file"
                                accept=".xlsx"
                                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                                className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-white file:px-3 file:py-1.5 file:text-sm"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="sales-branch">Branch these sales belong to</Label>
                            <select
                                id="sales-branch"
                                value={branchId}
                                onChange={(e) => setBranchId(e.target.value)}
                                className="h-9 w-full rounded-md border bg-white px-3 text-sm"
                            >
                                <option value="">Select branch</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>{b.name}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                )}

                {result && step !== 'choose' && (
                    <div className="space-y-3">
                        <div className="flex flex-wrap gap-2 text-sm">
                            <span className={cn('rounded-full px-3 py-1 font-medium', STATUS_STYLE.ok)}>
                                {result.created} {step === 'preview' ? 'sales ready to import' : 'sales imported'}
                            </span>
                            <span className={cn('rounded-full px-3 py-1 font-medium', STATUS_STYLE.skipped)}>
                                {result.skipped} skipped
                            </span>
                            <span className={cn('rounded-full px-3 py-1 font-medium', STATUS_STYLE.error)}>
                                {result.errors} with errors
                            </span>
                        </div>

                        {result.errors > 0 && step === 'preview' && (
                            <p className="text-sm text-muted-foreground">
                                A sale with an error is not imported at all (all its lines are skipped). Fix it in Excel
                                and upload again, or import the valid sales now.
                            </p>
                        )}

                        {shownRows.length > 0 && (
                            <div className="max-h-72 overflow-auto rounded-md border">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-14">Row</TableHead>
                                            <TableHead>Sale</TableHead>
                                            <TableHead className="text-right">Lines</TableHead>
                                            <TableHead className="text-right">Total</TableHead>
                                            <TableHead>Result</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {shownRows.map((r) => (
                                            <TableRow key={`${r.row}-${r.sale_number}`}>
                                                <TableCell className="tabular-nums">{r.row}</TableCell>
                                                <TableCell className="font-mono text-xs">{r.sale_number ?? '-'}</TableCell>
                                                <TableCell className="text-right tabular-nums">{r.lines}</TableCell>
                                                <TableCell className="text-right tabular-nums">
                                                    {r.total !== null ? formatMoney(r.total) : '-'}
                                                </TableCell>
                                                <TableCell>
                                                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_STYLE[r.status])}>
                                                        {STATUS_LABEL[r.status]}
                                                    </span>
                                                    {r.message && <p className="mt-1 text-xs text-muted-foreground">{r.message}</p>}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter>
                    {step === 'choose' && (
                        <>
                            <Button variant="outline" onClick={() => handleOpenChange(false)}>Cancel</Button>
                            <Button
                                onClick={() => run(true)}
                                disabled={!file || !branchId || isLoading}
                                className="bg-orange-600 hover:bg-orange-700"
                            >
                                <Upload className="mr-2 h-4 w-4" /> {isLoading ? 'Checking...' : 'Check file'}
                            </Button>
                        </>
                    )}
                    {step === 'preview' && result && (
                        <>
                            <Button variant="outline" onClick={reset} disabled={isLoading}>Back</Button>
                            <Button
                                onClick={() => run(false)}
                                disabled={result.created === 0 || isLoading}
                                className="bg-orange-600 hover:bg-orange-700"
                            >
                                {isLoading ? 'Importing...' : `Import ${result.created} sales`}
                            </Button>
                        </>
                    )}
                    {step === 'done' && (
                        <Button onClick={() => handleOpenChange(false)} className="bg-orange-600 hover:bg-orange-700">
                            Done
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
import { useRef, useState } from 'react';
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
import {
    useDownloadProductTemplateMutation,
    useImportProductsMutation,
} from '@/features/products/productsApi';
import { cn } from '@/lib/utils';
import type { ImportResult } from '@/types';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    branches: { id: string; name: string }[];
    /** set when the user belongs to one branch: the branch select is locked */
    lockedBranchId?: string;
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

// supports both error shapes: { error: { message } } and { detail }
const errorMessage = (err: unknown) => {
    const data = (err as { data?: { error?: { message?: string }; detail?: unknown } })?.data;
    if (data?.error?.message) return data.error.message;
    if (typeof data?.detail === 'string') return data.detail;
    return 'Something went wrong. Please try again.';
};

export default function ImportProductsDialog({ open, onOpenChange, branches, lockedBranchId }: Props) {
    const [step, setStep] = useState<Step>('choose');
    const [file, setFile] = useState<File | null>(null);
    const [branchId, setBranchId] = useState(lockedBranchId ?? '');
    const [result, setResult] = useState<ImportResult | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const [importProducts, { isLoading }] = useImportProductsMutation();
    const [downloadTemplate, { isLoading: downloading }] = useDownloadProductTemplateMutation();

    const reset = () => {
        setStep('choose');
        setFile(null);
        setResult(null);
        setBranchId(lockedBranchId ?? '');
        if (inputRef.current) inputRef.current.value = '';
    };

    const handleOpenChange = (o: boolean) => {
        if (!o) reset();
        onOpenChange(o);
    };

    const run = async (dryRun: boolean) => {
        if (!file) {
            toast.error('Choose an Excel file first.');
            return;
        }
        try {
            const r = await importProducts({ file, dryRun, branchId: branchId || undefined }).unwrap();
            setResult(r);
            setStep(dryRun ? 'preview' : 'done');
            if (!dryRun) toast.success(`${r.created} products imported`);
        } catch (err) {
            toast.error(errorMessage(err));
        }
    };

    const shownRows = !result ? [] : step === 'done' ? result.rows.filter((r) => r.status !== 'created') : result.rows;

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Import products from Excel</DialogTitle>
                </DialogHeader>

                {step === 'choose' && (
                    <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3 rounded-lg border bg-orange-50/50 p-3">
                            <div className="flex items-center gap-2 text-sm">
                                <FileSpreadsheet className="h-4 w-4 text-orange-600" />
                                Start from the template so the columns are correct.
                            </div>
                            <Button variant="outline" size="sm" onClick={() => downloadTemplate()} disabled={downloading}>
                                <Download className="mr-2 h-4 w-4" /> Template
                            </Button>
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="import-file">Excel file (.xlsx, max 5 MB, 1000 rows)</Label>
                            <input
                                id="import-file"
                                ref={inputRef}
                                type="file"
                                accept=".xlsx"
                                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                                className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-white file:px-3 file:py-1.5 file:text-sm"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="import-branch">Branch for the opening stock</Label>
                            <select
                                id="import-branch"
                                value={branchId}
                                disabled={Boolean(lockedBranchId)}
                                onChange={(e) => setBranchId(e.target.value)}
                                className="h-9 w-full rounded-md border bg-white px-3 text-sm disabled:bg-zinc-50 disabled:text-zinc-500"
                            >
                                <option value="">Select branch</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>{b.name}</option>
                                ))}
                            </select>
                            <p className="text-xs text-muted-foreground">
                                Needed only if your file has an "Opening stock" column. Existing SKUs are skipped, never changed.
                            </p>
                        </div>
                    </div>
                )}

                {result && step !== 'choose' && (
                    <div className="space-y-3">
                        <div className="flex flex-wrap gap-2 text-sm">
                            <span className={cn('rounded-full px-3 py-1 font-medium', STATUS_STYLE.ok)}>
                                {result.created} {step === 'preview' ? 'ready to import' : 'imported'}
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
                                Rows with errors will not be imported. Fix them in Excel and upload again, or import the valid rows now.
                            </p>
                        )}

                        {shownRows.length > 0 && (
                            <div className="max-h-72 overflow-auto rounded-md border">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-14">Row</TableHead>
                                            <TableHead>SKU</TableHead>
                                            <TableHead>Name</TableHead>
                                            <TableHead>Result</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {shownRows.map((r) => (
                                            <TableRow key={r.row}>
                                                <TableCell className="tabular-nums">{r.row}</TableCell>
                                                <TableCell className="font-mono text-xs">{r.sku ?? '-'}</TableCell>
                                                <TableCell className="max-w-40 truncate">{r.name ?? '-'}</TableCell>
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
                            <Button onClick={() => run(true)} disabled={!file || isLoading} className="bg-orange-600 hover:bg-orange-700">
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
                                {isLoading ? 'Importing...' : `Import ${result.created} products`}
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
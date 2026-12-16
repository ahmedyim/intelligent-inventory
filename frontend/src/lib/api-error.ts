// Works with both error shapes: { error: { message } } (your backend) and { detail } (FastAPI default)
export function errorMessage(err: unknown): string {
    const data = (err as { data?: { error?: { message?: string }; detail?: unknown } })?.data;
    if (data?.error?.message) return data.error.message;
    const detail = data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
    return 'Something went wrong. Please try again.';
}
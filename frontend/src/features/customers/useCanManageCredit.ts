import { useAppSelector } from '@/app/hooks';

// Must match MANAGER_ROLES in the backend (app/crud/customers.py)
const MANAGER_ROLES = ['super_admin', 'branch_admin'];

export function useCanManageCredit(): boolean {
    const role = useAppSelector((s) => s.auth.user?.role);
    return MANAGER_ROLES.includes(String(role ?? '').toLowerCase());
}
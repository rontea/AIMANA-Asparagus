import { API_BASE, handleResponse } from './utils';
import type { InstallStatus, InstallerRuntimeConfig, InstallSummary } from '../../types';

const getInstallSetupHeaders = (): Record<string, string> => {
    if (typeof window === 'undefined') return {};
    const token = window.sessionStorage.getItem('aimana_install_setup_token') || '';
    return token ? { 'x-install-setup-token': token } : {};
};

export interface AppVersionPayload {
    name: string;
    version: string;
    checkedAt: number;
}

export interface BetaReleasePayload {
    installedVersion: string;
    checkedAt: number;
    release: { version: string; url: string } | null;
    updateAvailable: boolean;
}

export interface InstallBackupMigrationResult {
    success: boolean;
    migration: {
        fileName: string;
        sourceVersion: string | null;
        sourceTimestamp: number | null;
        totalRowsRestored: number;
        uploadsRestored: number;
        backupStatus: 'complete' | 'partial' | null;
        warnings: string[];
    };
}

export const app = {
    getBetaRelease: async (): Promise<BetaReleasePayload> => {
        const res = await fetch(`${API_BASE}/app/beta-release`, { cache: 'no-store' });
        return handleResponse(res);
    },
    getVersion: async (): Promise<AppVersionPayload> => {
        const res = await fetch(`${API_BASE}/app/version`, {
            cache: 'no-store'
        });
        return handleResponse(res);
    },
    getInstallStatus: async (): Promise<InstallStatus> => {
        const res = await fetch(`${API_BASE}/app/install-status`, {
            cache: 'no-store'
        });
        return handleResponse(res);
    },
    bootstrapAdmin: async (payload: { email: string; password: string; name?: string }) => {
        const res = await fetch(`${API_BASE}/app/bootstrap/admin`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getInstallSetupHeaders() },
            body: JSON.stringify(payload)
        });
        return handleResponse(res);
    },
    migrateFromFullBackup: async (file: File): Promise<InstallBackupMigrationResult> => {
        const form = new FormData();
        form.append('backup', file, file.name);
        const res = await fetch(`${API_BASE}/app/bootstrap/migrate`, {
            method: 'POST',
            headers: getInstallSetupHeaders(),
            body: form
        });
        return handleResponse(res);
    },
    saveInstallConfig: async (payload: { instanceName: string; mode?: string; notes?: string }) => {
        const res = await fetch(`${API_BASE}/app/bootstrap/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getInstallSetupHeaders() },
            body: JSON.stringify(payload)
        });
        return handleResponse(res);
    },
    finalizeInstall: async () => {
        const res = await fetch(`${API_BASE}/app/bootstrap/finalize`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getInstallSetupHeaders() }
        });
        return handleResponse(res);
    },
    getRuntimeConfig: async (): Promise<InstallerRuntimeConfig> => {
        const res = await fetch(`${API_BASE}/app/bootstrap/runtime-config`, {
            cache: 'no-store',
            headers: getInstallSetupHeaders()
        });
        return handleResponse(res);
    },
    getInstallSummary: async (): Promise<InstallSummary> => {
        const res = await fetch(`${API_BASE}/app/install-summary`, {
            cache: 'no-store'
        });
        return handleResponse(res);
    },
    saveRuntimeConfig: async (payload: Record<string, string | boolean>) => {
        const res = await fetch(`${API_BASE}/app/bootstrap/runtime-config`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...getInstallSetupHeaders() },
            body: JSON.stringify(payload)
        });
        return handleResponse(res);
    }
};

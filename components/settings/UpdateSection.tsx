import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { BetaReleasePayload } from '../../services/api/app';

interface UpdateSectionProps {
    currentVersion: string;
    latestVersion: string;
    checkedAt: number | null;
    isChecking: boolean;
    isReloading: boolean;
    updateAvailable: boolean;
    error: string | null;
    betaRelease: BetaReleasePayload | null;
    isCheckingRelease: boolean;
    releaseError: string | null;
    onCheckRelease: () => void;
    onCheckNow: () => void;
    onUpdateNow: () => void;
}

export const UpdateSection: React.FC<UpdateSectionProps> = ({
    currentVersion, latestVersion, checkedAt, isChecking, isReloading, updateAvailable, error,
    betaRelease, isCheckingRelease, releaseError, onCheckRelease, onCheckNow, onUpdateNow
}) => (
    <section className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden shadow-lg">
        <div className="p-6 border-b border-slate-700 flex items-center gap-2">
            <RefreshCw size={20} className="text-amber-400" />
            <h2 className="text-lg font-semibold text-white">Client Update</h2>
            <span className="ml-auto text-xs text-amber-300">Super User</span>
        </div>
        <div className="p-8 space-y-6">
            <div className="rounded-xl border border-amber-500/30 p-5 space-y-3">
                <h3 className="font-semibold text-white">Beta application releases</h3>
                <p className="text-sm text-slate-300">Check GitHub for a published beta release. Installing a release requires a manual server upgrade.</p>
                <p><a className="text-amber-300 underline text-sm" href="https://github.com/rontea/AIMANA-Asparagus/blob/beta/docs/beta-updates.md" target="_blank" rel="noopener noreferrer">Manual upgrade guide</a></p>
                <button type="button" onClick={onCheckRelease} disabled={isCheckingRelease}
                    className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-60">
                    {isCheckingRelease ? 'Checking…' : 'Check Update'}
                </button>
                {releaseError && <p role="alert" className="text-sm text-red-400">{releaseError}</p>}
                {betaRelease && <div role="status" className="text-sm text-slate-200 space-y-2">
                    <p>Installed server: v{betaRelease.installedVersion}</p>
                    {betaRelease.release ? <>
                        <p>Latest published beta: v{betaRelease.release.version} — {betaRelease.updateAvailable ? 'Update available' : 'No newer beta release available'}</p>
                        <a className="text-amber-300 underline" href={betaRelease.release.url} target="_blank" rel="noopener noreferrer">View release notes on GitHub</a>
                    </> : <p>No beta releases have been published yet.</p>}
                    <p>Last checked: {new Date(betaRelease.checkedAt).toLocaleString()}</p>
                </div>}
            </div>
            <div className="rounded-xl border border-slate-700 p-5 space-y-3">
                <h3 className="font-semibold text-white">Browser session</h3>
                <p className="text-sm text-slate-300">Compare this browser with the running server. Reloading only refreshes the browser; it does not upgrade the application.</p>
                <p className="text-sm text-slate-200">Browser: v{currentVersion} · Server: v{latestVersion} · {updateAvailable ? 'Versions differ' : 'Versions match'}</p>
                <p className="text-xs text-slate-400">Last checked: {checkedAt ? new Date(checkedAt).toLocaleString() : 'Not checked yet'}</p>
                {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
                <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={onCheckNow} disabled={isChecking || isReloading} className="rounded-lg border border-slate-600 px-4 py-2 text-sm text-white disabled:opacity-60">{isChecking ? 'Checking…' : 'Check browser version'}</button>
                    <button type="button" onClick={onUpdateNow} disabled={!updateAvailable || isReloading} className="rounded-lg bg-slate-600 px-4 py-2 text-sm text-white disabled:opacity-60">{isReloading ? 'Reloading…' : 'Reload browser'}</button>
                </div>
            </div>
        </div>
    </section>
);

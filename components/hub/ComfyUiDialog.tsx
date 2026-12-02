import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { readApiErrorMessage } from '../../utils/userFacingErrors';
import type { TabID } from '../../hooks/useEngineManagement';
import { ModalHeader } from './ManagementModal/Layout/ModalHeader';
import { ModalTabs } from './ManagementModal/Layout/ModalTabs';
import { ModalFooter } from './ManagementModal/Layout/ModalFooter';

interface Props {
    onClose: () => void;
    engine?: { id?: string; label?: string; comfyReferenceImages?: boolean };
}
interface Connection { origin: string; effectiveOrigin: string; }
interface LocalModel {
    file: string;
    folder: string;
    label: string;
    registered: boolean;
    supported: boolean;
    detail: string;
}

const tabs = { logic: 'Network', meta: 'Workflows', ui: 'Controls' } as const;

export function ComfyUiDialog({ onClose, engine }: Props) {
    const [tab, setTab] = useState<TabID>('logic');
    const [connection, setConnection] = useState<Connection | null>(null);
    const [origin, setOrigin] = useState('');
    const [connectionMessage, setConnectionMessage] = useState('');
    const [connectionError, setConnectionError] = useState('');
    const [saving, setSaving] = useState(false);
    const [checking, setChecking] = useState(false);
    const [saved, setSaved] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [models, setModels] = useState<LocalModel[]>([]);
    const fileInput = useRef<HTMLInputElement>(null);

    const dirty = connection !== null && origin.trim() !== connection.origin;

    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            try {
                const res = await fetch('/api/comfyui/configuration', { signal: controller.signal, cache: 'no-store' });
                if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not load the ComfyUI connection.'));
                const config: Connection = await res.json();
                if (controller.signal.aborted) return;
                setConnection(config);
                setOrigin(config.origin);
            } catch (error) {
                if (!controller.signal.aborted) setConnectionError(error instanceof Error ? error.message : 'Could not load the ComfyUI connection.');
            }
        })();
        return () => controller.abort();
    }, []);

    async function saveConnection() {
        setSaving(true);
        setConnectionError('');
        setConnectionMessage('');
        setSaved(false);
        try {
            const res = await fetch('/api/comfyui/configuration', {
                method: 'PUT', headers: api.auth.getAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ origin: origin.trim() })
            });
            if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not save the ComfyUI connection.'));
            const config: Connection = await res.json();
            setConnection(config);
            setOrigin(config.origin);
            setSaved(true);
            setConnectionMessage('Connection settings saved.');
        } catch (error) {
            setConnectionError(error instanceof Error ? error.message : 'Could not save the ComfyUI connection.');
        } finally { setSaving(false); }
    }

    async function checkConnection() {
        setChecking(true);
        setConnectionError('');
        setConnectionMessage('');
        try {
            const res = await fetch('/api/comfyui/configuration/check', { method: 'POST', headers: api.auth.getAuthHeaders() });
            if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not connect to ComfyUI.'));
            const { version } = await res.json();
            setConnectionMessage(`ComfyUI${version ? ` ${version}` : ''} is reachable and its image stream is ready.`);
        } catch (error) {
            setConnectionError(error instanceof Error ? error.message : 'Could not connect to ComfyUI.');
        } finally { setChecking(false); }
    }

    async function disconnect() {
        if (!window.confirm('Remove all ComfyUI workflows and the saved connection from AIMANA? Your ComfyUI installation, models and archived images will remain.')) return;
        setSaving(true);
        setConnectionError('');
        setConnectionMessage('');
        try {
            const res = await fetch('/api/comfyui/configuration', { method: 'DELETE', headers: api.auth.getAuthHeaders() });
            if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not remove the ComfyUI connection.'));
            window.dispatchEvent(new Event('aimana-registry-updated'));
            onClose();
        } catch (error) {
            setConnectionError(error instanceof Error ? error.message : 'Could not remove the ComfyUI connection.');
        } finally { setSaving(false); }
    }

    const loadModels = useCallback(async () => {
        try {
            const res = await fetch('/api/comfyui/models', {
                headers: api.auth.getAuthHeaders(),
                cache: 'no-store'
            });
            if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not read local ComfyUI models.'));
            setModels(await res.json());
        } catch (error) {
            setModels([]);
            setMessage(error instanceof Error ? error.message : 'Could not read local ComfyUI models.');
        }
    }, []);

    useEffect(() => {
        if (tab === 'meta') {
            setMessage('');
            void loadModels();
        }
    }, [tab, loadModels, connection?.effectiveOrigin]);

    async function register(file?: File) {
        setBusy(true);
        setMessage('');
        try {
            if (file && file.size > 256 * 1024) throw new Error('Choose an API workflow smaller than 256 KB.');
            const label = file?.name.replace(/(?:\.api)?\.json$/i, '');
            const res = await fetch(file ? '/api/comfyui/workflows' : '/api/comfyui/sync', {
                method: 'POST', headers: api.auth.getAuthHeaders({ 'Content-Type': 'application/json' }),
                body: file ? JSON.stringify({ label, workflow: JSON.parse(await file.text()) }) : undefined
            });
            if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not register the workflow.'));
            const { count } = await res.json();
            setMessage(file ? label + ' is available in the image Lab.' : count
                ? count + (count === 1 ? ' local workflow is' : ' local workflows are') + ' available in the image Lab.'
                : 'Connected. No supported workflow models were found. See the installed model list below.');
            await loadModels();
            window.dispatchEvent(new Event('aimana-registry-updated'));
        } catch (error) {
            setMessage(error instanceof SyntaxError ? 'Choose a valid ComfyUI API JSON file.' :
                error instanceof Error ? error.message : 'Could not register the workflow.');
        } finally {
            setBusy(false);
            if (fileInput.current) fileInput.current.value = '';
        }
    }

    return <div className="fixed inset-0 z-[400] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-xl" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
        <section role="dialog" aria-modal="true" aria-label="Configure Intelligence" className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-[2.5rem] border border-slate-800 bg-[#0c0c0c] shadow-2xl ring-1 ring-white/10">
            <ModalHeader isNew={false} engineId={engine?.label || 'ComfyUI'} onClose={onClose} />
            <ModalTabs activeTab={tab} setActiveTab={setTab} isProgrammable category="Visual" tabs={tabs} />
            <div className="flex-1 overflow-y-auto bg-[#080808] p-8 text-sm text-slate-300">
            {tab === 'logic' && <div className="space-y-4">
                <h4 className="font-semibold text-white">ComfyUI connection</h4>
                <label htmlFor="comfy-server-origin" className="block text-xs text-slate-300">Server URL</label>
                <input id="comfy-server-origin" type="url" autoFocus value={origin} disabled={!connection || saving || checking}
                    placeholder={connection?.effectiveOrigin || 'http://127.0.0.1:8188'}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-white"
                    onChange={event => { setOrigin(event.target.value); setSaved(false); setConnectionMessage(''); setConnectionError(''); }} />
                <p className="text-xs text-slate-400">This connection applies to all local ComfyUI workflows. Leave it blank to use the server default.</p>
                {connection?.effectiveOrigin && <p className="text-xs text-slate-300">Current connection: <code>{connection.effectiveOrigin}</code></p>}
                <button type="button" disabled={!connection || dirty || saving || checking}
                    onClick={() => void checkConnection()} className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50">
                    {checking ? 'Checking…' : 'Check Connection'}
                </button>
                {dirty && <p className="text-xs text-slate-400">Save the new address before checking it.</p>}
                {connectionError && <p role="alert" className="text-red-400">{connectionError}</p>}
                {connectionMessage && <p role="status" className="text-emerald-400">{connectionMessage}</p>}
                <div className="border-t border-slate-800 pt-4 space-y-2">
                    <p>Remove the saved address and all registered ComfyUI workflows from AIMANA. ComfyUI, its models, and images already in the Neural Archive stay in place.</p>
                    <button type="button" disabled={saving || checking} onClick={() => void disconnect()} className="rounded-xl border border-red-700 px-4 py-2 text-red-300 disabled:opacity-50">Remove ComfyUI from AIMANA</button>
                </div>
            </div>}
            {tab === 'ui' && <div className="space-y-4">
                <h4 className="font-semibold text-white">Workflow controls</h4>
                <p>AIMANA shows the dimensions, seed, steps, and guidance that the selected workflow exposes.</p>
                <p>For reference images, select a compatible Qwen Image 2.1 workflow in the image Lab or Bulk Studio. In the left Inference Console, open <strong>Studio Config → Reference images</strong> to upload a file or choose one from a project.</p>
            </div>}
            {tab === 'meta' && <div className="space-y-5">
            <p>Local model files are discovered from the ComfyUI installation. Sync adds the supported workflows to the Checkpoint Hub and image Lab.</p>
            {dirty && <p className="text-xs text-slate-400">Save the new address before syncing models.</p>}
            <button disabled={busy || dirty || saving} onClick={() => register()} className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50">Sync models to Checkpoint Hub</button>
            <div className="max-h-64 overflow-auto rounded-xl border border-slate-800">
                <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-900 text-slate-400">
                        <tr><th className="px-3 py-2">Installed model</th><th className="px-3 py-2">Status</th></tr>
                    </thead>
                    <tbody>
                        {models.map(model => (
                            <tr key={model.folder + ':' + model.file} className="border-t border-slate-800">
                                <td className="px-3 py-2">
                                    <span className="block text-slate-200">{model.label}</span>
                                    <span className="block break-all text-[10px] text-slate-500">{model.file}</span>
                                </td>
                                <td className="px-3 py-2">
                                    <span className={model.registered ? 'text-emerald-300' : model.supported ? 'text-amber-300' : 'text-slate-400'}>
                                        {model.registered ? 'In Checkpoint Hub' : model.supported ? 'Ready to sync' : model.detail}
                                    </span>
                                </td>
                            </tr>
                        ))}
                        {models.length === 0 && <tr><td className="px-3 py-3 text-slate-500" colSpan={2}>No local model files found.</td></tr>}
                    </tbody>
                </table>
            </div>
            <div className="space-y-3 border-t border-slate-800 pt-4">
                <h3 className="font-semibold text-white">Use your own workflow</h3>
                <p>Install the AIMANA Input node and its UI extension package in ComfyUI, then restart ComfyUI. AIMANA supplies the prompts and generation settings; those widgets stay disabled in the ComfyUI node.</p>
                <a href="/comfyui/aimana_input.py" download className="block text-indigo-300 underline">Download AIMANA Input node</a>
                <a href="/comfyui/aimana_input_web/__init__.py" download className="block text-indigo-300 underline">Download AIMANA Input UI package initializer</a>
                <a href="/comfyui/aimana_input_web/aimana_input.js" download className="block text-indigo-300 underline">Download AIMANA Input UI lock extension</a>
                <p>Connect the node outputs to your workflow, finish with one Save Image node, then export in API format. For runs started in AIMANA, the PNG streams directly to AIMANA for archiving.</p>
                <a href="/comfyui/qwen-image-2.1.api.json" download className="block text-indigo-300 underline">Download the Qwen Image 2.1 starter workflow</a>
                <a href="/comfyui/z-image-turbo.api.json" download className="block text-indigo-300 underline">Download the Z-Image example</a>
                <input type="file" accept=".json" ref={fileInput} hidden onChange={e => { if (e.target.files?.[0]) register(e.target.files[0]); }} />
                <button disabled={busy} onClick={() => fileInput.current?.click()} className="rounded-xl border border-slate-600 px-4 py-2 disabled:opacity-50">Import API workflow</button>
            </div>
            <p role="status" className="text-indigo-200">{busy ? 'Registering workflows…' : message}</p>
            </div>}
            </div>
            <ModalFooter onClose={onClose} onSave={saveConnection} saveLabel="Save connection"
                disableCommit={!dirty || checking} isSaving={saving} showSuccess={saved} />
        </section>
    </div>;
}

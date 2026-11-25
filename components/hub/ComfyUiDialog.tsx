import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { readApiErrorMessage } from '../../utils/userFacingErrors';

interface Props { onClose: () => void; }
interface LocalModel {
    file: string;
    folder: string;
    label: string;
    registered: boolean;
    supported: boolean;
    detail: string;
}

export function ComfyUiDialog({ onClose }: Props) {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [models, setModels] = useState<LocalModel[]>([]);
    const fileInput = useRef<HTMLInputElement>(null);

    async function loadModels() {
        try {
            const res = await fetch('/api/comfyui/models', {
                headers: api.auth.getAuthHeaders(),
                cache: 'no-store'
            });
            if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Could not read local ComfyUI models.'));
            setModels(await res.json());
            setMessage('');
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Could not read local ComfyUI models.');
        }
    }

    useEffect(() => { void loadModels(); }, []);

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

    return <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/80 p-4" onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="comfy-title" className="w-full max-w-lg space-y-5 rounded-3xl border border-slate-700 bg-slate-950 p-6 text-sm text-slate-300">
            <div className="flex items-center justify-between">
                <h2 id="comfy-title" className="text-lg font-bold text-white">Local ComfyUI</h2>
                <button autoFocus onClick={onClose} className="rounded-lg px-3 py-2 hover:bg-slate-800">Close</button>
            </div>
            <p>Local model files are discovered from the ComfyUI installation. Sync adds the supported workflows to the Checkpoint Hub and image Lab.</p>
            <button disabled={busy} onClick={() => register()} className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50">Sync models to Checkpoint Hub</button>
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
                <p>Connect the node outputs to your workflow, finish with one Save Image node, then export in API format.</p>
                <a href="/comfyui/qwen-image-2.1.api.json" download className="block text-indigo-300 underline">Download the Qwen Image 2.1 starter workflow</a>
                <a href="/comfyui/z-image-turbo.api.json" download className="block text-indigo-300 underline">Download the Z-Image example</a>
                <input type="file" accept=".json" ref={fileInput} hidden onChange={e => { if (e.target.files?.[0]) register(e.target.files[0]); }} />
                <button disabled={busy} onClick={() => fileInput.current?.click()} className="rounded-xl border border-slate-600 px-4 py-2 disabled:opacity-50">Import API workflow</button>
            </div>
            <p role="status" className="text-indigo-200">{busy ? 'Registering workflows…' : message}</p>
        </section>
    </div>;
}

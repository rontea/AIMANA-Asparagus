import { useRef, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Loader2, Upload, X } from 'lucide-react';

interface Props {
    image?: string | null;
    label?: string;
    fromProject?: boolean;
    disabled?: boolean;
    loading?: boolean;
    multiple?: boolean;
    accept?: string;
    onFiles: (files: File[]) => void;
    onProjectItem: (itemId: string) => void;
    onBrowse: () => void;
    onClear?: () => void;
}

export function ReferenceImageBrowser({
    image, label = 'Image-to-Image', fromProject, disabled = false, loading = false,
    multiple = false, accept = 'image/*', onFiles, onProjectItem, onBrowse, onClear
}: Props) {
    const input = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const busy = disabled || loading;

    return <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 px-1">
            <label className="text-[11px] font-black text-slate-400 uppercase tracking-[0.25em] flex items-center gap-2">
                <ImageIcon size={12} className="text-blue-400" /> Reference Image
            </label>
            <button type="button" disabled={busy} onClick={onBrowse}
                className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-widest text-cyan-300 transition-all hover:bg-cyan-500/20 hover:text-white disabled:opacity-40">
                <FolderOpen size={12} /> From Projects
            </button>
        </div>
        <div role="group" aria-label="Reference image upload area" aria-disabled={busy}
            onClick={() => { if (!busy && !image) input.current?.click(); }}
            onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => {
                event.preventDefault();
                setDragging(false);
                if (busy) return;
                const itemId = event.dataTransfer.getData('application/x-aimana-asset');
                if (itemId) onProjectItem(itemId);
                else onFiles(Array.from(event.dataTransfer.files).slice(0, multiple ? undefined : 1));
            }}
            className={`relative group min-h-40 rounded-2xl border-2 border-dashed transition-all flex flex-col items-center justify-center overflow-hidden ${busy ? 'opacity-50' : 'cursor-pointer'} ${
                dragging ? 'border-indigo-500 bg-indigo-500/10' : image ? 'border-blue-500/50 bg-blue-500/5' : 'border-slate-800 bg-black/40 hover:border-blue-500/30 hover:bg-blue-500/5'
            }`}>
            {image ? <>
                <img src={image} className="w-full h-40 object-contain p-3 opacity-95" alt="Reference" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/75 to-transparent px-4 py-3">
                    <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-[9px] font-black uppercase tracking-widest text-white/90">{label}</p>
                            <p className="mt-1 text-[9px] text-slate-300">{fromProject ? 'Attached from project assets' : 'Attached from upload or drag and drop'}</p>
                        </div>
                        <div className="flex items-center gap-2 opacity-0 translate-y-2 group-hover:translate-y-0 group-hover:opacity-100 focus-within:opacity-100 transition-all">
                            <button type="button" disabled={busy} onClick={event => { event.stopPropagation(); onBrowse(); }}
                                className="rounded-xl border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-[9px] font-black uppercase tracking-widest text-cyan-200 hover:bg-cyan-500/25">Change</button>
                            <button type="button" disabled={busy} aria-label="Remove reference image" onClick={event => { event.stopPropagation(); onClear?.(); }}
                                className="p-2.5 bg-red-600 text-white rounded-xl shadow-2xl hover:bg-red-500 transition-all active:scale-95"><X size={16} /></button>
                        </div>
                    </div>
                </div>
            </> : <div className="text-center space-y-2 p-4">
                <button type="button" disabled={busy} aria-label="Upload reference images" onClick={event => { event.stopPropagation(); input.current?.click(); }}
                    className="p-3 bg-slate-800 rounded-2xl text-slate-500 group-hover:text-blue-400 transition-colors mx-auto w-fit disabled:opacity-40">
                    {loading ? <Loader2 size={24} className="animate-spin" /> : <Upload size={24} />}
                </button>
                <p className="text-[10px] font-black uppercase text-slate-500 tracking-widest">{label}</p>
                <p className="text-[9px] text-slate-600 font-medium">Click to upload, drag and drop, or attach from projects</p>
                <div className="pt-2">
                    <button type="button" disabled={busy} onClick={event => { event.stopPropagation(); onBrowse(); }}
                        className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-[9px] font-black uppercase tracking-widest text-cyan-300 transition-all hover:bg-cyan-600 hover:text-white disabled:opacity-40">
                        <FolderOpen size={12} /> Browse Projects
                    </button>
                </div>
            </div>}
            <input ref={input} type="file" hidden accept={accept} multiple={multiple} disabled={busy}
                aria-label="Upload reference image files" onChange={event => {
                    const files = Array.from(event.currentTarget.files || []);
                    event.currentTarget.value = '';
                    onFiles(files);
                }} />
        </div>
    </div>;
}

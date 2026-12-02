import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { api } from '../../../../services/api';
import { COMFY_REFERENCE_LIMIT, getComfyReferenceUrl, uploadComfyReference, type ComfyReferenceSelection } from '../../../../services/comfyUiService';
import { ArtifactSelectorModal } from '../../../../extensions/image-editor/components/ArtifactSelectorModal';
import { ReferenceImageBrowser } from './ReferenceImageBrowser';

interface Props {
    selection: ComfyReferenceSelection;
    onChange: (selection: ComfyReferenceSelection) => void;
    disabled: boolean;
}

export function ComfyReferenceControls({ selection, onChange, disabled }: Props) {
    const [pickerTarget, setPickerTarget] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const { enabled, images } = selection;
    const canAttach = !disabled && !loading && images.length < COMFY_REFERENCE_LIMIT;

    async function uploadFiles(files: File[]) {
        if (!canAttach || files.length === 0) return;
        setError('');
        setLoading(true);
        const nextImages = [...images];
        let uploaded = false;
        try {
            if (images.length + files.length > COMFY_REFERENCE_LIMIT) throw new Error('Attach up to 10 reference images.');
            for (const file of files) {
                const image = await uploadComfyReference(file);
                uploaded = true;
                if (!nextImages.some(entry => entry.itemId === image.itemId)) nextImages.push(image);
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not upload the selected images.');
        } finally {
            if (uploaded) onChange({ enabled: true, images: nextImages });
            setLoading(false);
        }
    }

    async function addImages(itemIds: string[], replaceId?: string) {
        if (disabled || loading || (!replaceId && !canAttach)) return;
        setLoading(true);
        setPickerTarget(null);
        setError('');
        try {
            if (replaceId && (itemIds.length !== 1 || !images.some(image => image.itemId === replaceId))) {
                throw new Error('Choose one image to replace this reference.');
            }
            if (replaceId && images.some(image => image.itemId === itemIds[0] && image.itemId !== replaceId)) {
                throw new Error('This image is already attached in another reference slot.');
            }
            const ids = [...new Set(itemIds)].filter(id => !images.some(image => image.itemId === id));
            if (!replaceId && images.length + ids.length > COMFY_REFERENCE_LIMIT) throw new Error('Attach up to 10 reference images.');
            const selected = await Promise.all(ids.map(async itemId => {
                const item = await api.items.get(itemId);
                const url = item?.currentRevision?.fileUrl;
                if (!url) throw new Error('A selected image has no source file.');
                return { itemId, url: getComfyReferenceUrl(url) };
            }));
            if (selected.length) onChange({
                enabled: replaceId ? enabled : true,
                images: replaceId
                    ? images.map(image => image.itemId === replaceId ? selected[0] : image)
                    : [...images, ...selected]
            });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not attach the selected images.');
        } finally {
            setLoading(false);
        }
    }

    function moveImage(index: number, direction: number) {
        const reordered = [...images];
        const target = index + direction;
        [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
        onChange({ enabled, images: reordered });
    }

    return <section aria-label="Qwen reference images" className="space-y-3">
        <ReferenceImageBrowser multiple accept="image/png,image/jpeg,image/webp"
            disabled={!canAttach} loading={loading}
            onFiles={files => { void uploadFiles(files); }}
            onProjectItem={id => { void addImages([id]); }}
            onBrowse={() => setPickerTarget('add')} />
        <p className="text-xs text-slate-400">{images.length}/{COMFY_REFERENCE_LIMIT} reference images</p>
        <p className="text-xs text-slate-400">PNG, JPEG, or WebP. Large images are automatically resized to fit the reference limits.</p>
        <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={enabled} disabled={disabled || loading}
                onChange={event => onChange({ images, enabled: event.target.checked })} />
            Use reference images
        </label>
        {loading && <p role="status" className="text-xs text-slate-400">Adding reference images...</p>}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        {images.length > 0 && <>
            <p className="text-xs text-slate-400">The first image is the edit target. Refer to the images in your prompt as {'<image1>'}, {'<image2>'}, and so on.</p>
            {!enabled && <p className="text-xs text-amber-300">References are off for the next run.</p>}
            <ol aria-label="Attached Qwen references" className="space-y-3">
                {images.map((image, index) => <li key={image.itemId} className="flex gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
                    <img src={image.url} alt={`Reference ${index + 1}`} className="h-16 w-16 shrink-0 rounded-xl bg-black/40 object-contain" />
                    <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <code className="font-semibold text-white">{`<image${index + 1}>`}</code>
                                <p className="mt-1 text-[10px] text-slate-400">{index === 0 ? 'Edit target' : 'Reference'}</p>
                            </div>
                            <div className="flex shrink-0 gap-1">
                                <button type="button" disabled={disabled || loading || index === 0} aria-label={`Move reference ${index + 1} up`}
                                    onClick={() => moveImage(index, -1)} className="rounded p-1.5 hover:bg-slate-800 disabled:opacity-30"><ArrowUp size={14} /></button>
                                <button type="button" disabled={disabled || loading || index === images.length - 1} aria-label={`Move reference ${index + 1} down`}
                                    onClick={() => moveImage(index, 1)} className="rounded p-1.5 hover:bg-slate-800 disabled:opacity-30"><ArrowDown size={14} /></button>
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={disabled || loading} aria-label={`Replace reference ${index + 1}`}
                                onClick={() => setPickerTarget(image.itemId)} className="rounded-lg border border-cyan-500/20 px-2 py-1.5 text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-40">Replace</button>
                            <button type="button" disabled={disabled || loading} aria-label={`Remove reference ${index + 1}`}
                                onClick={() => onChange({ enabled: enabled && images.length > 1, images: images.filter(entry => entry.itemId !== image.itemId) })}
                                className="rounded-lg border border-slate-700 px-2 py-1.5 hover:bg-slate-800 disabled:opacity-40">Remove</button>
                        </div>
                    </div>
                </li>)}
            </ol>
        </>}
        {pickerTarget !== null && <ArtifactSelectorModal key={pickerTarget} isOpen
            onClose={() => setPickerTarget(null)} allowMultiple={pickerTarget === 'add'}
            onSelect={ids => { void addImages(ids, pickerTarget === 'add' ? undefined : pickerTarget); }} ingestContext="reference" />}
    </section>;
}

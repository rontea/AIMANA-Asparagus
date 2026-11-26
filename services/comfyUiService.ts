import { api } from './api';
import { ensureReferenceAsset } from './pollinationsService';
import { readApiErrorMessage } from '../utils/userFacingErrors';

export const COMFY_REFERENCE_LIMIT = 10;
const maxReferenceBytes = 4 * 1024 * 1024;
const maxTotalReferenceBytes = 20 * 1024 * 1024;
export interface ComfyReference {
    itemId: string;
    url: string;
}
export interface ComfyReferenceSelection {
    enabled: boolean;
    images: ComfyReference[];
}

export function getComfyReferenceUrl(source: string) {
    const url = new URL(source, window.location.origin);
    if (url.origin !== window.location.origin || !/^\/(storage\/uploads|uploads)\//.test(url.pathname)) {
        throw new Error('Choose an image stored in AIMANA.');
    }
    return url.pathname + url.search;
}

const readBlob = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(blob);
});

export function validateComfyReferenceFiles(files: Blob[]) {
    if (files.some(file => !/^image\/(png|jpeg|webp)$/.test(file.type) || !file.size || file.size > maxReferenceBytes)) {
        throw new Error('Each reference image must be a PNG, JPEG, or WebP up to 4 MB.');
    }
    if (files.reduce((bytes, file) => bytes + file.size, 0) > maxTotalReferenceBytes) {
        throw new Error('Reference images may total up to 20 MB per run.');
    }
}

export async function uploadComfyReference(file: File): Promise<ComfyReference> {
    const asset = await ensureReferenceAsset(await readBlob(file));
    if (!asset?.referenceItemId || !asset.fileUrl) throw new Error('Could not save the reference image to AIMANA.');
    return { itemId: asset.referenceItemId, url: getComfyReferenceUrl(asset.fileUrl) };
}

async function encodeReferences(selection: ComfyReferenceSelection | undefined, signal?: AbortSignal) {
    if (!selection?.enabled) return undefined;
    if (!selection.images.length) throw new Error('Add a reference image or turn off Use reference images.');
    if (selection.images.length > COMFY_REFERENCE_LIMIT) throw new Error('Attach up to 10 reference images.');
    let totalBytes = 0;
    const encoded: string[] = [];
    for (const image of selection.images) {
        const url = getComfyReferenceUrl(image.url);
        const response = await fetch(url, { redirect: 'error', signal });
        if (!response.ok) throw new Error('Could not read a reference image from AIMANA.');
        const blob = await response.blob();
        validateComfyReferenceFiles([blob]);
        totalBytes += blob.size;
        if (totalBytes > maxTotalReferenceBytes) throw new Error('Reference images may total up to 20 MB per run.');
        encoded.push(await readBlob(blob));
    }
    return encoded;
}

interface ComfyImageRequest {
    model: string;
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    seed?: string;
    steps?: number;
    cfg?: number;
    references?: ComfyReferenceSelection;
    useCustomReferenceSize?: boolean;
}

export async function generateLocalComfyImage({ references, ...controls }: ComfyImageRequest, signal?: AbortSignal) {
    const referenceImages = await encodeReferences(references, signal);
    const res = await fetch('/api/comfyui/generate', {
        method: 'POST',
        headers: api.auth.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ...controls, referenceImages }),
        signal
    });
    if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Local ComfyUI generation failed.'));
    const blob = await res.blob();
    if (blob.type !== 'image/png') throw new Error('Expected a PNG from local ComfyUI.');
    const base64 = (await readBlob(blob)).split(',')[1];
    return {
        base64, mimeType: blob.type,
        referenceItemIds: referenceImages && references ? references.images.map(image => image.itemId) : undefined,
        comfyJobId: res.headers.get('X-ComfyUI-Job'),
        comfySettings: JSON.parse(res.headers.get('X-ComfyUI-Settings') || '{}')
    };
}

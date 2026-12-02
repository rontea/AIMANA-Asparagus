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
    for (const file of files) {
        if (!file.size) throw new Error('The reference image is empty. Choose another image.');
        if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Reference images must be PNG, JPEG, or WebP.');
        if (file.size > maxReferenceBytes) throw new Error('The reference image exceeds 4 MB after resizing. Choose a smaller image.');
    }
    if (files.reduce((bytes, file) => bytes + file.size, 0) > maxTotalReferenceBytes) {
        throw new Error('Reference images may total up to 20 MB per run.');
    }
}

// Stored files can have a missing or incorrect Content-Type. Use their bytes,
// rather than their filename or HTTP metadata, to select the data URI type.
export async function prepareComfyReference(blob: Blob, maxBytes = maxReferenceBytes): Promise<Blob> {
    if (!blob.size) throw new Error('The reference image is empty. Choose another image.');
    const header = atob((await readBlob(blob.slice(0, 12))).split(',')[1]);
    const startsWith = (bytes: number[]) => bytes.every((byte, index) => header.charCodeAt(index) === byte);
    const type = startsWith([137, 80, 78, 71, 13, 10, 26, 10]) ? 'image/png'
        : startsWith([255, 216, 255]) ? 'image/jpeg'
        : header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP' ? 'image/webp' : '';
    if (!type) throw new Error('Reference images must contain PNG, JPEG, or WebP image data. Export the image in one of these formats and try again.');
    const normalized = blob.slice(0, blob.size, type);
    if (normalized.size <= maxBytes) return normalized;

    const source = URL.createObjectURL(normalized);
    try {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error('Could not decode the reference image. Export it again and retry.'));
            image.src = source;
        });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not resize the reference image in this browser.');
        let scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
        for (let attempt = 0; attempt < 16; attempt++) {
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            // PNG preserves transparency and avoids introducing JPEG artifacts.
            const result = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!result) throw new Error('Could not resize the reference image in this browser.');
            if (result.size <= maxBytes) return result;
            scale *= 0.75;
        }
        throw new Error('Could not fit the reference image within the upload limit. Choose a smaller image.');
    } finally {
        URL.revokeObjectURL(source);
    }
}

export async function uploadComfyReference(file: File): Promise<ComfyReference> {
    const asset = await ensureReferenceAsset(await readBlob(await prepareComfyReference(file)));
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
        const blob = await prepareComfyReference(await response.blob(), Math.min(maxReferenceBytes, Math.floor(maxTotalReferenceBytes / selection.images.length)));
        signal?.throwIfAborted();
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

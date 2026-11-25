import { api } from './api';
import { readApiErrorMessage } from '../utils/userFacingErrors';

interface ComfyImageRequest {
    model: string;
    prompt: string;
    negativePrompt?: string;
    width: number;
    height: number;
    seed?: string;
    steps?: number;
    cfg?: number;
}

export async function generateLocalComfyImage(controls: ComfyImageRequest) {
    const res = await fetch('/api/comfyui/generate', {
        method: 'POST',
        headers: api.auth.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(controls)
    });
    if (!res.ok) throw new Error(await readApiErrorMessage(res, 'Local ComfyUI generation failed.'));
    const blob = await res.blob();
    if (blob.type !== 'image/png') throw new Error('Expected a PNG from local ComfyUI.');
    const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the ComfyUI image.'));
        reader.readAsDataURL(blob);
    });
    return {
        base64, mimeType: blob.type,
        comfyJobId: res.headers.get('X-ComfyUI-Job'),
        comfySettings: JSON.parse(res.headers.get('X-ComfyUI-Settings') || '{}')
    };
}

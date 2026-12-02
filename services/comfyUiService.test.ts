import { afterEach, expect, it, vi } from 'vitest';
import { prepareComfyReference, validateComfyReferenceFiles } from './comfyUiService';

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([
    [png, 'image/png'],
    [new Uint8Array([255, 216, 255, 224]), 'image/jpeg'],
    ['RIFF0000WEBP', 'image/webp']
])('recognizes image contents even with incorrect metadata', async (bytes, type) => {
    const input = new Blob([bytes], { type: 'application/octet-stream' });
    const output = await prepareComfyReference(input);
    expect(output.type).toBe(type);
    expect(output.size).toBe(input.size);
});

it('rejects empty files and non-image content labelled as PNG', async () => {
    await expect(prepareComfyReference(new Blob([]))).rejects.toThrow('empty');
    await expect(prepareComfyReference(new Blob(['not an image'], { type: 'image/png' }))).rejects.toThrow('image data');
});

function mockResize(blobs: (Blob | null)[]) {
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:reference', revokeObjectURL: revoke });
    vi.stubGlobal('Image', class {
        naturalWidth = 2000;
        naturalHeight = 1000;
        onload?: () => void;
        set src(_value: string) { this.onload?.(); }
    });
    const draw = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(blobs.shift() ?? null));
    return { draw, revoke };
}

it('resizes over-budget images with their aspect ratio and PNG transparency preserved', async () => {
    const output = new Blob([png], { type: 'image/png' });
    const { draw, revoke } = mockResize([new Blob([new Uint8Array(200)]), output]);
    const input = new Blob([png, new Uint8Array(200)]);
    expect(await prepareComfyReference(input, 100)).toBe(output);
    expect(draw.mock.calls.map(call => call.slice(1))).toEqual([[0, 0, 2000, 1000], [0, 0, 1500, 750]]);
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png');
    expect(revoke).toHaveBeenCalledWith('blob:reference');
});

it('cleans up when the browser cannot encode a resized image', async () => {
    const { revoke } = mockResize([null]);
    await expect(prepareComfyReference(new Blob([png, new Uint8Array(200)]), 100)).rejects.toThrow('Could not resize');
    expect(revoke).toHaveBeenCalledOnce();
});

it('keeps the final per-image and total payload limits enforced', () => {
    const image = new Blob([new Uint8Array(4 * 1024 * 1024)], { type: 'image/png' });
    expect(() => validateComfyReferenceFiles([image])).not.toThrow();
    expect(() => validateComfyReferenceFiles(Array(6).fill(image))).toThrow('20 MB');
    expect(() => validateComfyReferenceFiles([new Blob([image, 'x'], { type: image.type })])).toThrow('4 MB');
});

import { afterEach, expect, it, vi } from 'vitest';
import { clearDynamicRegistryCache, loadDynamicRegistry } from './index';

afterEach(() => {
    vi.unstubAllGlobals();
    clearDynamicRegistryCache();
});

it('keeps newly synced workflows when an older registry read finishes last', async () => {
    let finishOld!: (value: Response) => void;
    const old = new Promise<Response>(resolve => { finishOld = resolve; });
    const fresh = [{ id: 'local-model', label: 'Local', category: 'Visual', provider: 'comfyui' }];
    const fetch = vi.fn().mockReturnValueOnce(old).mockResolvedValueOnce(Response.json(fresh));
    vi.stubGlobal('fetch', fetch);
    const beforeSync = loadDynamicRegistry();
    window.dispatchEvent(new Event('aimana-registry-updated'));
    await loadDynamicRegistry({ force: true });
    finishOld(Response.json([]));
    await beforeSync;
    expect((await loadDynamicRegistry()).map(model => model.id)).toEqual(['local-model']);
    expect(fetch).toHaveBeenCalledTimes(2);
});

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBulkStudio } from './useBulkStudio';
import { api } from '../services/api';
import { generateMediaWithPollinations } from '../services/pollinationsService';
import { consumePollenCredit } from '../utils/pollenCreditBalance';

vi.mock('../services/api', () => ({ api: {
    auth: { getAuthHeaders: () => ({}) },
    settings: {
        get: vi.fn().mockResolvedValue({}),
        getBulkStudioState: vi.fn().mockResolvedValue({ tasks: [], variables: [] }),
        replaceBulkStudioState: vi.fn().mockResolvedValue({})
    },
    projects: { list: vi.fn().mockResolvedValue([]) },
    items: {
        list: vi.fn().mockResolvedValue([]),
        create: vi.fn().mockResolvedValue({ id: 'image', currentRevision: { id: 'revision' } })
    },
    revisions: { update: vi.fn().mockResolvedValue({}) }
} }));
vi.mock('../components/project/lab/LabSidebar', () => ({ RATIO_CONFIG: { '3:4': { apiValue: '3:4' } } }));
vi.mock('../components/project/lab/ModelSelector/registry/index', () => ({
    loadDynamicRegistry: vi.fn().mockResolvedValue([
        { id: 'local-workflow', label: 'Local workflow', provider: 'comfyui' },
        { id: 'pollinations-flux', label: 'Flux', provider: 'pollinations' }
    ])
}));
vi.mock('../services/pollinationsService', async importOriginal => ({
    ...await importOriginal<typeof import('../services/pollinationsService')>(),
    generateMediaWithPollinations: vi.fn().mockResolvedValue({ base64: 'aW1hZ2U=', mimeType: 'image/png', pollenUsed: '0.1' })
}));
vi.mock('../utils/pollenCreditBalance', () => ({ consumePollenCredit: vi.fn() }));

const labState = {
    model: 'local-workflow', selectedRatio: '3:4', seed: '0', negativePrompt: 'fog',
    dynamicParams: { comfySteps: 1, comfyCfg: 1 },
    getComfyWorkflowParams: (id: string) => id === 'local-workflow' ? { comfySteps: 9, comfyCfg: 2 } : {},
    getComfyReferences: () => ({ enabled: false, images: [{ itemId: 'saved-reference', url: '/storage/uploads/reference.png' }] })
};
const comfySettings = { seed: 0, steps: 9, cfg: 2, width: 768, height: 1024 };

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (String(url).endsWith('/storage/uploads/reference.png')) return {
            ok: true, blob: async () => new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' })
        };
        if (url === '/api/projects/archive') return { json: async () => ({ id: 'archive' }) };
        if (url === '/api/comfyui/generate') return {
            ok: true,
            headers: new Headers({ 'X-ComfyUI-Job': 'job-123', 'X-ComfyUI-Settings': JSON.stringify(comfySettings) }),
            blob: async () => new Blob(['image'], { type: 'image/png' })
        };
        throw new Error('Unexpected request: ' + url);
    }));
});

async function setupTask(state = labState) {
    const hook = renderHook(() => useBulkStudio(state));
    await waitFor(() => expect(api.settings.getBulkStudioState).toHaveBeenCalled());
    await act(async () => { hook.result.current.setTasks([{ id: 'task', prompt: 'A cup', status: 'pending', progress: 0 }]); });
    return hook;
}

it('routes a ComfyUI bulk task to its endpoint and archives its job and actual settings without pollen charges', async () => {
    const { result } = await setupTask();
    await act(async () => { expect(await result.current.processTask('task', 'local-workflow')).toBe('success'); });
    const call = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/comfyui/generate');
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        model: 'local-workflow', prompt: 'A cup', negativePrompt: 'fog',
        width: 768, height: 1024, seed: '0', steps: 9, cfg: 2
    });
    expect(call?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(generateMediaWithPollinations).not.toHaveBeenCalled();
    expect(consumePollenCredit).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/storage/uploads/reference.png'))).toBe(false);
    const saved = vi.mocked(api.revisions.update).mock.calls[0][0];
    expect(JSON.parse(saved.aiParameters!)).toMatchObject({
        engine_id: 'local-workflow', advanced_params: { seed: '0', comfyJobId: 'job-123', comfySettings }
    });
    expect(result.current.tasks).toEqual([]);
});

it('reads an enabled reference and archives its AIMANA item ID', async () => {
    const { result } = await setupTask({ ...labState, getComfyReferences: () => ({
        enabled: true, images: [{ itemId: 'saved-reference', url: '/storage/uploads/reference.png' }]
    }) });
    await act(async () => { expect(await result.current.processTask('task', 'local-workflow')).toBe('success'); });
    const call = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/comfyui/generate');
    expect(JSON.parse(String(call?.[1]?.body)).referenceImages).toEqual(['data:image/png;base64,iVBORw0KGgo=']);
    const saved = vi.mocked(api.revisions.update).mock.calls[0][0];
    expect(JSON.parse(saved.aiParameters!).advanced_params.referenceItemIds).toEqual(['saved-reference']);
});

it('keeps Pollinations generation and credit accounting working', async () => {
    const { result } = await setupTask();
    await act(async () => { expect(await result.current.processTask('task', 'pollinations-flux')).toBe('success'); });
    expect(generateMediaWithPollinations).toHaveBeenCalledOnce();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => url === '/api/comfyui/generate')).toBe(false);
    expect(consumePollenCredit).toHaveBeenCalledWith('0.1', 'Bulk Studio');
});

it('cancels an in-flight ComfyUI request and returns its task to pending', async () => {
    const { result } = await setupTask();
    let requestSignal: AbortSignal | undefined;
    vi.mocked(fetch).mockImplementation((_url, options) => new Promise((_resolve, reject) => {
        requestSignal = options?.signal as AbortSignal;
        requestSignal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    let pending: ReturnType<typeof result.current.processTask>;
    await act(async () => { pending = result.current.processTask('task', 'local-workflow'); });
    await waitFor(() => expect(requestSignal).toBeDefined());
    await act(async () => {
        result.current.cancelTask('task');
        expect(await pending).toBe('stopped');
    });
    expect(requestSignal?.aborted).toBe(true);
    expect(result.current.tasks[0].status).toBe('pending');
    expect(api.items.create).not.toHaveBeenCalled();
});

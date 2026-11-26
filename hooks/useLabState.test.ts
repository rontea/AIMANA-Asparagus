import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLabState } from './useLabState';

const qwen = 'comfyui-local-qwen';
const zImage = 'comfyui-local-z-image';

vi.mock('../services/api', () => ({ api: {
    auth: { getAuthHeaders: () => ({}), getUser: () => null },
    settings: {
        getLabWorkspaceState: vi.fn(async () => ({ state: {
            model: qwen,
            dynamicParams: { comfySteps: 1, comfyCfg: 2, quality: 'high' }
        } })),
        replaceLabWorkspaceState: vi.fn().mockResolvedValue({})
    }
} }));

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [
        { id: qwen, provider: 'comfyui', uiConfigJson: [{ key: 'comfySteps', type: 'slider', default: 25 }, { key: 'comfyCfg', type: 'slider', default: 1 }] },
        { id: zImage, provider: 'comfyui', uiConfigJson: [{ key: 'comfySteps', type: 'slider', default: 8 }, { key: 'comfyCfg', type: 'slider', default: 1 }] }
    ] })));
});

afterEach(() => vi.unstubAllGlobals());

it('uses workflow defaults instead of old shared settings and remembers overrides only for their workflow', async () => {
    const { result } = renderHook(() => useLabState());
    await waitFor(() => expect(result.current.paramSchema[0]?.default).toBe(25));
    expect(result.current.dynamicParams).toEqual({ quality: 'high' });
    expect(result.current.getComfyWorkflowParams(qwen)).toEqual({});

    act(() => {
        result.current.setModel(zImage);
        result.current.setDynamicParam('comfySteps', 1);
    });
    await waitFor(() => expect(result.current.paramSchema[0]?.default).toBe(8));
    expect(result.current.dynamicParams.comfySteps).toBe(1);
    expect(result.current.getComfyWorkflowParams(qwen)).toEqual({});

    act(() => result.current.setModel(qwen));
    await waitFor(() => expect(result.current.paramSchema[0]?.default).toBe(25));
    expect(result.current.dynamicParams.comfySteps).toBeUndefined();
    expect(result.current.getComfyWorkflowParams(zImage)).toEqual({ comfySteps: 1 });
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ManagementModal } from './ManagementModal';

vi.mock('../../services/api', () => ({ api: { auth: { getAuthHeaders: (headers = {}) => headers } } }));

afterEach(() => vi.unstubAllGlobals());

it('uses Configure Intelligence to save and check a ComfyUI address and open workflow registration', async () => {
    const user = userEvent.setup();
    const request = vi.fn(async (url: string, options?: RequestInit) => {
        if (url.endsWith('/check')) return Response.json({ version: '0.37.0' });
        if (url.endsWith('/models')) return Response.json([]);
        if (options?.method === 'PUT') {
            expect(JSON.parse(String(options.body))).toEqual({ origin: 'http://127.0.0.1:8000' });
            return Response.json({ origin: 'http://127.0.0.1:8000', effectiveOrigin: 'http://127.0.0.1:8000' });
        }
        return Response.json({ origin: '', effectiveOrigin: 'http://127.0.0.1:8188' });
    });
    vi.stubGlobal('fetch', request);
    render(<ManagementModal isOpen onClose={() => {}} engine={{ id: 'ComfyUI', provider: 'comfyui' }} />);

    expect(screen.getByRole('dialog', { name: 'Configure Intelligence' })).toBeVisible();
    const url = screen.getByRole('textbox', { name: 'Server URL' });
    await waitFor(() => expect(url).toBeEnabled());
    await user.type(url, 'http://127.0.0.1:8000');
    expect(screen.getByRole('button', { name: 'Check Connection' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save connection' }));
    await user.click(screen.getByRole('button', { name: 'Check Connection' }));
    expect(await screen.findByRole('status')).toHaveTextContent('image stream is ready');

    await user.click(screen.getByRole('button', { name: 'Workflows' }));
    expect(await screen.findByRole('button', { name: 'Sync models to Checkpoint Hub' })).toBeVisible();
    expect(request).toHaveBeenCalledWith('/api/comfyui/models', expect.anything());
});

it('asks before removing the connection and registered workflows', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const request = vi.fn(async () => Response.json({ origin: '', effectiveOrigin: 'http://127.0.0.1:8188' }));
    const onClose = vi.fn();
    vi.stubGlobal('fetch', request);
    render(<ManagementModal isOpen onClose={onClose} engine={{ id: 'ComfyUI', provider: 'comfyui' }} />);
    await screen.findByText(/Current connection:/);
    await user.click(screen.getByRole('button', { name: 'Remove ComfyUI from AIMANA' }));
    expect(request).not.toHaveBeenCalledWith('/api/comfyui/configuration', expect.objectContaining({ method: 'DELETE' }));
    await user.click(screen.getByRole('button', { name: 'Remove ComfyUI from AIMANA' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith('/api/comfyui/configuration', expect.objectContaining({ method: 'DELETE' }));
    confirm.mockRestore();
});

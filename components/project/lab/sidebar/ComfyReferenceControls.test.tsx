import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ComfyReferenceControls } from './ComfyReferenceControls';
import type { ComfyReferenceSelection } from '../../../../services/comfyUiService';
import { useLabState } from '../../../../hooks/useLabState';
import { LabSidebar } from '../LabSidebar';

vi.mock('../../../../services/api', () => ({ api: {
    items: { get: async (id: string) => ({ currentRevision: { fileUrl: `/storage/uploads/${id}.png` } }) },
    settings: { getLabWorkspaceState: async () => ({ state: null }), replaceLabWorkspaceState: async () => ({}) },
    auth: { getAuthHeaders: () => ({}), getUser: () => null }
} }));

vi.mock('../../../../extensions/image-editor/components/ArtifactSelectorModal', () => ({
    ArtifactSelectorModal: ({ onSelect, allowMultiple }: { onSelect: (ids: string[]) => void; allowMultiple?: boolean }) => (
        allowMultiple === false
            ? <><button onClick={() => onSelect(['replacement'])}>Select replacement</button>
                <button onClick={() => onSelect(['slot-1'])}>Select existing reference</button></>
            : <button onClick={() => onSelect(['first', 'second'])}>Select two images</button>
    )
}));

it('shows the Qwen upload in Studio Config while reference mode is off', async () => {
    localStorage.clear();
    const model = { id: 'comfyui-local-qwen', label: 'Qwen Image 2.1 (INT8)', provider: 'comfyui', category: 'Visual' as const, comfyReferenceImages: true,
        icon: null, color: '', desc: '', limits: '', efficiency: 'Local', ratios: ['1:1'] };
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 503 }));
    try {
        function Console() {
            const lab = useLabState(model.id);
            const noop = () => {};
            return <LabSidebar {...lab} registry={[model]} hasApiKey onSelectKey={noop} onSetVae={lab.setVae}
                onOpenModelSelector={noop} onOpenLoraSelector={noop} onOpenEmbeddingSelector={noop}
                onOpenControlNetSelector={noop} onAddTriggerWord={noop} onGenerate={noop} isGenerating={false} />;
        }
        render(<Console />);
        expect(screen.getByRole('heading', { name: /Inference Console/ })).toBeVisible();
        const studio = within(screen.getByRole('heading', { name: 'Studio Config' }).parentElement!);
        expect(studio.getByRole('button', { name: 'Upload reference images' })).toBeVisible();
        expect(studio.getByRole('button', { name: 'Browse Projects' })).toBeVisible();
        expect(studio.getByRole('checkbox', { name: 'Use reference images' })).not.toBeChecked();
    } finally {
        vi.unstubAllGlobals();
    }
});

it('attaches a project asset dropped on the existing image browser', async () => {
    function Workspace() {
        const [selection, setSelection] = useState<ComfyReferenceSelection>({ enabled: false, images: [] });
        return <ComfyReferenceControls selection={selection} onChange={setSelection} disabled={false} />;
    }
    render(<Workspace />);
    fireEvent.drop(screen.getByRole('group', { name: 'Reference image upload area' }), {
        dataTransfer: { getData: () => 'dropped', files: [] }
    });
    expect(await screen.findByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/dropped.png');
    expect(screen.getByRole('checkbox', { name: 'Use reference images' })).toBeChecked();
});

it('keeps reference slots in the chosen order when toggled off and on', async () => {
    const user = userEvent.setup();
    function Workspace() {
        const [selection, setSelection] = useState<ComfyReferenceSelection>({ enabled: false, images: [] });
        return <ComfyReferenceControls selection={selection} onChange={setSelection} disabled={false} />;
    }
    render(<Workspace />);

    const toggle = screen.getByRole('checkbox', { name: 'Use reference images' });
    expect(toggle).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'From Projects' }));
    await user.click(screen.getByRole('button', { name: 'Select two images' }));
    expect(await screen.findByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/first.png');

    await user.click(screen.getByRole('button', { name: 'Move reference 2 up' }));
    await user.click(toggle);
    expect(screen.getByRole('img', { name: 'Reference 1' })).toBeVisible();
    expect(screen.getByText('References are off for the next run.')).toBeVisible();
    await user.click(toggle);
    expect(screen.getByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/second.png');
});

it('stacks ten references and replaces in place at the limit, then renumbers after removal', async () => {
    const user = userEvent.setup();
    function Workspace() {
        const [selection, setSelection] = useState<ComfyReferenceSelection>({ enabled: true,
            images: Array.from({ length: 10 }, (_, index) => ({ itemId: `slot-${index}`, url: `/storage/uploads/slot-${index}.png` }))
        });
        return <ComfyReferenceControls selection={selection} onChange={setSelection} disabled={false} />;
    }
    render(<Workspace />);
    expect(screen.getByRole('list', { name: 'Attached Qwen references' }).children).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'From Projects' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Replace reference 1' }));
    await user.click(screen.getByRole('button', { name: 'Select replacement' }));
    expect(await screen.findByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/replacement.png');
    expect(screen.getByRole('img', { name: 'Reference 2' })).toHaveAttribute('src', '/storage/uploads/slot-1.png');
    expect(screen.getAllByRole('img')).toHaveLength(10);
    await user.click(screen.getByRole('button', { name: 'Remove reference 1' }));
    expect(screen.getByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/slot-1.png');
    expect(screen.queryByRole('img', { name: 'Reference 10' })).toBeNull();
    expect(screen.getByRole('button', { name: 'From Projects' })).toBeEnabled();
});

it('preserves the reference stack when a replacement is already attached elsewhere', async () => {
    const user = userEvent.setup();
    function Workspace() {
        const [selection, setSelection] = useState<ComfyReferenceSelection>({ enabled: false, images: [
            { itemId: 'slot-0', url: '/storage/uploads/slot-0.png' },
            { itemId: 'slot-1', url: '/storage/uploads/slot-1.png' }
        ] });
        return <ComfyReferenceControls selection={selection} onChange={setSelection} disabled={false} />;
    }
    render(<Workspace />);
    await user.click(screen.getByRole('button', { name: 'Replace reference 1' }));
    await user.click(screen.getByRole('button', { name: 'Select existing reference' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already attached');
    expect(screen.getByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/slot-0.png');
    expect(screen.getByRole('checkbox', { name: 'Use reference images' })).not.toBeChecked();
});

it('uploads a local file directly to the AIMANA archive and enables it as reference one', async () => {
    const request = vi.fn(async (_url: string, options?: RequestInit) => {
        expect(JSON.parse(String(options?.body))).toEqual({ dataUri: 'data:image/png;base64,iVBORw0KGgo=' });
        return Response.json({ referenceItemId: 'uploaded', fileUrl: '/storage/uploads/uploaded.png' });
    });
    vi.stubGlobal('fetch', request);
    try {
        function Workspace() {
            const [selection, setSelection] = useState<ComfyReferenceSelection>({ enabled: false, images: [] });
            return <ComfyReferenceControls selection={selection} onChange={setSelection} disabled={false} />;
        }
        render(<Workspace />);
        const user = userEvent.setup();
        await user.upload(screen.getByLabelText('Upload reference image files'), new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'reference.png', { type: 'image/png' }));
        expect(await screen.findByRole('img', { name: 'Reference 1' })).toHaveAttribute('src', '/storage/uploads/uploaded.png');
        expect(screen.getByRole('checkbox', { name: 'Use reference images' })).toBeChecked();
        expect(request).toHaveBeenCalledWith('/api/proxy/reference-assets/ensure', expect.objectContaining({ method: 'POST' }));
    } finally {
        vi.unstubAllGlobals();
    }
});

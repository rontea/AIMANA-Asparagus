import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ReferenceImageBrowser } from './ReferenceImageBrowser';

it('keeps single-image preview, project browsing, and removal available to existing callers', async () => {
    const browse = vi.fn();
    const clear = vi.fn();
    render(<ReferenceImageBrowser image="/storage/uploads/reference.png" fromProject
        onFiles={vi.fn()} onProjectItem={vi.fn()} onBrowse={browse} onClear={clear} />);
    const user = userEvent.setup();
    expect(screen.getByRole('img', { name: 'Reference' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'From Projects' }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(browse).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole('button', { name: 'Remove reference image' }));
    expect(clear).toHaveBeenCalledOnce();
});

it('passes dropped files in order for Qwen and blocks drops while busy', () => {
    const files = [new File(['one'], 'one.png', { type: 'image/png' }), new File(['two'], 'two.png', { type: 'image/png' })];
    const onFiles = vi.fn();
    const props = { multiple: true, onFiles, onProjectItem: vi.fn(), onBrowse: vi.fn() };
    const { rerender } = render(<ReferenceImageBrowser {...props} />);
    const drop = () => fireEvent.drop(screen.getByRole('group', { name: 'Reference image upload area' }), {
        dataTransfer: { getData: () => '', files }
    });
    drop();
    expect(onFiles).toHaveBeenCalledWith(files);
    rerender(<ReferenceImageBrowser {...props} loading />);
    drop();
    expect(onFiles).toHaveBeenCalledOnce();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { dbRun } from '../db.js';
import { canUserAccessUpload } from '../utils/uploadAccess.js';

const makeId = (prefix) => `${prefix}-${crypto.randomUUID()}`;
const uploadUrl = (relativePath) => `/storage/uploads/${relativePath}`;

test('uploaded files are scoped to project membership or the owning chat user', async () => {
    const now = Date.now();
    const userA = { id: makeId('upload-user-a'), role: 'user' };
    const userB = { id: makeId('upload-user-b'), role: 'user' };
    const projectA = makeId('upload-project-a');
    const projectB = makeId('upload-project-b');
    const itemA = makeId('upload-item-a');
    const itemB = makeId('upload-item-b');
    const revisionA = makeId('upload-revision-a');
    const revisionB = makeId('upload-revision-b');
    const chatItemA = makeId('upload-chat-item-a');
    const revisionPath = `upload-access/${revisionA}.png`;
    const projectBPath = `upload-access/${revisionB}.png`;
    const secondaryPath = `upload-access/${revisionA}-sidecar.webp`;
    const referencePath = `upload-access/${revisionA}-reference.png`;
    const chatItemPath = `upload-access/${revisionA}-chat.png`;
    const userAPath = `chat_media/${userA.id.replace(/[^a-zA-Z0-9]/g, '_')}/image/${revisionA}.png`;
    const userBPath = `chat_media/${userB.id.replace(/[^a-zA-Z0-9]/g, '_')}/image/${revisionA}.png`;
    const legacyDraftPath = `Prompt_Manager/Staging/${revisionA}.png`;
    const newDraftPath = `Prompt_Manager/Staging/${Buffer.from(userA.id).toString('base64url')}/${revisionA}.png`;

    try {
        await dbRun(
            `INSERT INTO projects (id, name, ownerId, isSystem, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)`,
            [projectA, 'Upload access A', userA.id, now, now]
        );
        await dbRun(
            `INSERT INTO projects (id, name, ownerId, isSystem, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)`,
            [projectB, 'Upload access B', userB.id, now, now]
        );
        await dbRun(
            `INSERT INTO items (id, projectId, currentRevisionId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)`,
            [itemA, projectA, revisionA, now, now]
        );
        await dbRun(
            `INSERT INTO items (id, projectId, currentRevisionId, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)`,
            [itemB, projectB, revisionB, now, now]
        );
        await dbRun(
            `INSERT INTO revisions (id, itemId, versionNumber, storage, fileUrl, secondaryFilesJson, createdAt)
             VALUES (?, ?, 1, 'local', ?, ?, ?)`,
            [revisionA, itemA, uploadUrl(revisionPath), JSON.stringify([{ url: uploadUrl(secondaryPath) }]), now]
        );
        await dbRun(
            `INSERT INTO revisions (id, itemId, versionNumber, storage, fileUrl, createdAt)
             VALUES (?, ?, 1, 'local', ?, ?)`,
            [revisionB, itemB, `/uploads/${projectBPath}`, now]
        );
        await dbRun(
            `INSERT INTO reference_assets (ownerId, hash, itemId, projectId, fileUrl, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [userA.id, revisionA, itemA, projectA, uploadUrl(referencePath), now, now]
        );
        await dbRun(
            `INSERT INTO chat_items (id, projectId, title, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)`,
            [chatItemA, projectA, 'Upload access chat', now, now]
        );
        await dbRun(
            `INSERT INTO chat_item_attachments (id, chatItemId, fileUrl, createdAt) VALUES (?, ?, ?, ?)`,
            [makeId('upload-chat-attachment'), chatItemA, uploadUrl(chatItemPath), now]
        );
        await dbRun(
            `INSERT INTO chat_session_attachments (id, userId, kind, fileUrl, createdAt, updatedAt)
             VALUES (?, ?, 'image', ?, ?, ?)`,
            [makeId('upload-session-a'), userA.id, uploadUrl(userAPath), now, now]
        );
        await dbRun(
            `INSERT INTO chat_session_attachments (id, userId, kind, fileUrl, createdAt, updatedAt)
             VALUES (?, ?, 'image', ?, ?, ?)`,
            [makeId('upload-session-b'), userB.id, `/uploads/${userBPath}`, now, now]
        );
        await dbRun(
            `INSERT INTO prompt_manager_drafts (id, userId, title, prompt, status, previewImageUrl, createdAt, updatedAt)
             VALUES (?, ?, 'Legacy draft', '', 'staging', ?, ?, ?)`,
            [makeId('upload-draft'), userA.id, uploadUrl(legacyDraftPath), now, now]
        );

        assert.equal(await canUserAccessUpload(revisionPath, userA), true, 'project owner can read the primary revision');
        assert.equal(await canUserAccessUpload(secondaryPath, userA), true, 'project owner can read secondary revision files');
        assert.equal(await canUserAccessUpload(referencePath, userA), true, 'project owner can read reference assets');
        assert.equal(await canUserAccessUpload(chatItemPath, userA), true, 'project owner can read chat item attachments');
        assert.equal(await canUserAccessUpload(projectBPath, userA), false, 'guessed file from another project is denied');
        assert.equal(await canUserAccessUpload(projectBPath, userB), true, 'project owner can use the legacy /uploads URL');
        assert.equal(await canUserAccessUpload(revisionPath, userB), false, 'guessed project file is denied to another user');
        assert.equal(await canUserAccessUpload(secondaryPath, userB), false, 'guessed sidecar file is denied to another user');
        assert.equal(await canUserAccessUpload(referencePath, userB), false, 'guessed reference file is denied to another user');
        assert.equal(await canUserAccessUpload(chatItemPath, userB), false, 'chat item attachment follows project access');
        assert.equal(await canUserAccessUpload(userAPath, userA), true, 'chat session attachment is readable by its owner');
        assert.equal(await canUserAccessUpload(userAPath, userB), false, 'chat session attachment is denied to another user');
        assert.equal(await canUserAccessUpload(userBPath, userA), false, 'guessed chat attachment is denied to another user');
        assert.equal(await canUserAccessUpload(userBPath, userB), true, 'legacy /uploads URL remains readable by its owner');
        assert.equal(await canUserAccessUpload(legacyDraftPath, userA), true, 'legacy Prompt Manager images retain their recorded owner');
        assert.equal(await canUserAccessUpload(newDraftPath, userA), true, 'new Prompt Manager staging images are owner-scoped');
        assert.equal(await canUserAccessUpload(newDraftPath, userB), false, 'new staging image path cannot be guessed by another user');
        assert.equal(await canUserAccessUpload('untracked/unknown.bin', userA), false, 'untracked upload paths are denied by default');
    } finally {
        await dbRun('DELETE FROM chat_item_attachments WHERE chatItemId = ?', [chatItemA]);
        await dbRun('DELETE FROM chat_items WHERE id = ?', [chatItemA]);
        await dbRun('DELETE FROM chat_session_attachments WHERE userId IN (?, ?)', [userA.id, userB.id]);
        await dbRun('DELETE FROM prompt_manager_drafts WHERE userId = ?', [userA.id]);
        await dbRun('DELETE FROM reference_assets WHERE ownerId = ? AND hash = ?', [userA.id, revisionA]);
        await dbRun('DELETE FROM revisions WHERE id IN (?, ?)', [revisionA, revisionB]);
        await dbRun('DELETE FROM items WHERE id IN (?, ?)', [itemA, itemB]);
        await dbRun('DELETE FROM projects WHERE id IN (?, ?)', [projectA, projectB]);
    }
});

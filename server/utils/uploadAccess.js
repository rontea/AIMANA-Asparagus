import path from 'path';
import { dbAll } from '../db.js';
import { canAccessProject } from './access.js';
import { sanitizeDirName } from './paths.js';

const normalizeUploadRelativePath = (value) => {
    if (typeof value !== 'string' || !value) return null;

    let decoded;
    try {
        decoded = decodeURIComponent(value).replace(/\\/g, '/');
    } catch {
        return null;
    }

    const parts = decoded.split('/').filter(Boolean);
    if (parts.some((part) => part === '.' || part === '..' || part.includes('\0'))) return null;
    const normalized = path.posix.normalize(parts.join('/'));
    if (!normalized || normalized === '.' || normalized.startsWith('../')) return null;
    return normalized;
};

export const getUploadRelativePath = (fileUrl) => {
    if (typeof fileUrl !== 'string') return null;
    const withoutQuery = fileUrl.split(/[?#]/, 1)[0].replace(/\\/g, '/');
    const markerIndex = withoutQuery.lastIndexOf('/uploads/');
    if (markerIndex < 0) return null;
    return normalizeUploadRelativePath(withoutQuery.slice(markerIndex + '/uploads/'.length));
};

const escapedLike = (value) => value.replace(/[\\%_]/g, '\\$&');
const getUrlLikePattern = (relativePath) => `%/uploads/${escapedLike(relativePath)}%`;

const isMatchingUrl = (fileUrl, relativePath) => getUploadRelativePath(fileUrl) === relativePath;

const hasMatchingSecondaryFile = (rawJson, relativePath) => {
    if (!rawJson) return false;
    try {
        const files = JSON.parse(rawJson);
        return Array.isArray(files) && files.some((file) => (
            isMatchingUrl(file?.url, relativePath) || isMatchingUrl(file?.fileUrl, relativePath)
        ));
    } catch {
        return false;
    }
};

const hasProjectAccess = async (projectId, user) => {
    if (!projectId) return false;
    return canAccessProject(projectId, user);
};

const canAccessProjectFile = async (relativePath, user) => {
    const pattern = getUrlLikePattern(relativePath);

    const revisions = await dbAll(
        `SELECT r.fileUrl, r.thumbnailLink, r.secondaryFilesJson, i.projectId
         FROM revisions r
         JOIN items i ON i.id = r.itemId
         WHERE r.fileUrl LIKE ? ESCAPE '\\'
            OR r.thumbnailLink LIKE ? ESCAPE '\\'
            OR r.secondaryFilesJson LIKE ? ESCAPE '\\'`,
        [pattern, pattern, pattern]
    );
    for (const revision of revisions) {
        const matches = isMatchingUrl(revision.fileUrl, relativePath)
            || isMatchingUrl(revision.thumbnailLink, relativePath)
            || hasMatchingSecondaryFile(revision.secondaryFilesJson, relativePath);
        if (matches && await hasProjectAccess(revision.projectId, user)) return true;
    }

    const references = await dbAll(
        `SELECT fileUrl, projectId FROM reference_assets WHERE fileUrl LIKE ? ESCAPE '\\'`,
        [pattern]
    );
    for (const reference of references) {
        if (isMatchingUrl(reference.fileUrl, relativePath) && await hasProjectAccess(reference.projectId, user)) return true;
    }

    const chatAttachments = await dbAll(
        `SELECT a.fileUrl, c.projectId
         FROM chat_item_attachments a
         JOIN chat_items c ON c.id = a.chatItemId
         WHERE a.fileUrl LIKE ? ESCAPE '\\'`,
        [pattern]
    );
    for (const attachment of chatAttachments) {
        if (isMatchingUrl(attachment.fileUrl, relativePath) && await hasProjectAccess(attachment.projectId, user)) return true;
    }

    return false;
};

const canAccessUserFile = async (relativePath, user) => {
    const pattern = getUrlLikePattern(relativePath);
    const attachments = await dbAll(
        `SELECT userId, fileUrl FROM chat_session_attachments WHERE fileUrl LIKE ? ESCAPE '\\'`,
        [pattern]
    );
    if (attachments.some((attachment) => (
        attachment.userId === user?.id && isMatchingUrl(attachment.fileUrl, relativePath)
    ))) return true;

    const drafts = await dbAll(
        `SELECT userId, previewImageUrl FROM prompt_manager_drafts WHERE previewImageUrl LIKE ? ESCAPE '\\'`,
        [pattern]
    );
    if (drafts.some((draft) => (
        draft.userId === user?.id && isMatchingUrl(draft.previewImageUrl, relativePath)
    ))) return true;

    // New Prompt Manager staging files are stored in an unambiguous, user-scoped
    // directory. This lets the uploader preview its image before a draft row is saved.
    const [root, scope, encodedUserId] = relativePath.split('/');
    if (root === 'Prompt_Manager' && scope === 'Staging' && encodedUserId) {
        const expectedUserId = Buffer.from(String(user?.id || ''), 'utf8').toString('base64url');
        if (encodedUserId === expectedUserId) return true;

        // Existing installs used a shared staging directory; retain access only
        // when an existing owner-specific draft row references that exact file.
    }

    const exactUserPath = `chat_media/${sanitizeDirName(user?.id || '')}/`;
    return relativePath.startsWith(exactUserPath) && attachments.some((attachment) => (
        attachment.userId === user?.id && isMatchingUrl(attachment.fileUrl, relativePath)
    ));
};

export const canUserAccessUpload = async (relativePath, user) => {
    if (!relativePath || !user?.id) return false;
    if (await canAccessProjectFile(relativePath, user)) return true;
    return canAccessUserFile(relativePath, user);
};

export const authorizeUploadRequest = async (req, res, next) => {
    try {
        const relativePath = normalizeUploadRelativePath(req.path);
        if (!relativePath || !(await canUserAccessUpload(relativePath, req.user))) {
            return res.status(404).json({ error: 'File not found' });
        }
        res.set('Cache-Control', 'private, no-store');
        return next();
    } catch (error) {
        return next(error);
    }
};


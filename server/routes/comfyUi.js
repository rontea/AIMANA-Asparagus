import express from 'express';
import { dbGet, dbRun, withTransaction } from '../db.js';
import { requireAdmin } from '../middleware.js';
import { ComfyError } from '../services/comfyWorkflow.js';
import { checkComfyConnection, comfyBaseUrl, generateImage, validateComfyOrigin } from '../services/comfyUi.js';

import { localModelInventory, registerWorkflow, syncLocalModels } from '../services/comfyRegistry.js';

const router = express.Router();
const handleError = (res, err) => err instanceof ComfyError
    ? res.status(err.status).json({ error: err.message })
    : res.safeError(err, 'The local ComfyUI operation failed.');

const connectionKey = 'comfyui_origin';
const savedOrigin = async () => (await dbGet('SELECT value FROM settings WHERE key=?', [connectionKey]))?.value || '';
const activeOrigin = async () => {
    const origin = await savedOrigin();
    return origin ? validateComfyOrigin(origin, 503) : comfyBaseUrl();
};

router.delete('/configuration', requireAdmin, async (_req, res) => {
    try {
        await withTransaction(async () => {
            await dbRun("DELETE FROM custom_engines WHERE provider='comfyui'");
            await dbRun('DELETE FROM settings WHERE key=?', [connectionKey]);
        });
        res.json({ success: true });
    } catch (err) { handleError(res, err); }
});

router.get('/configuration', requireAdmin, async (_req, res) => {
    try {
        const origin = await savedOrigin();
        let effectiveOrigin = origin;
        if (!effectiveOrigin) {
            try { effectiveOrigin = comfyBaseUrl(); }
            catch { /* An administrator can replace an invalid environment default. */ }
        }
        res.set('Cache-Control', 'no-store').json({ origin, effectiveOrigin });
    } catch (err) { handleError(res, err); }
});

router.put('/configuration', requireAdmin, async (req, res) => {
    try {
        if (typeof req.body?.origin !== 'string') throw new ComfyError('Enter a ComfyUI server URL or leave it blank to use the server default.');
        const origin = req.body.origin.trim() ? validateComfyOrigin(req.body.origin) : '';
        const effectiveOrigin = origin || comfyBaseUrl();
        await dbRun('INSERT INTO settings (key, value, updatedAt) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updatedAt=excluded.updatedAt',
            [connectionKey, origin, Date.now()]);
        res.json({ origin, effectiveOrigin });
    } catch (err) { handleError(res, err); }
});

router.post('/configuration/check', requireAdmin, async (_req, res) => {
    try { res.json(await checkComfyConnection(await activeOrigin())); }
    catch (err) { handleError(res, err); }
});

router.get('/models', requireAdmin, async (_req, res) => {
    try { res.set('Cache-Control', 'no-store').json(await localModelInventory(await activeOrigin())); }
    catch (err) { handleError(res, err); }
});

router.post('/sync', requireAdmin, async (_req, res) => {
    try { res.json(await syncLocalModels(await activeOrigin())); }
    catch (err) { handleError(res, err); }
});

router.post('/workflows', requireAdmin, async (req, res) => {
    try {
        const { label, workflow } = req.body;
        if (typeof label !== 'string' || !label.trim() || label.length > 120) throw new ComfyError('Use a workflow name of up to 120 characters.');
        if (JSON.stringify(workflow ?? null).length > 256 * 1024) throw new ComfyError('The workflow exceeds 256 KB.');
        const id = await registerWorkflow({ key: label.trim(), label: label.trim(), graph: workflow }, 'import');
        res.json({ id });
    } catch (err) { handleError(res, err); }
});

router.post('/generate', async (req, res) => {
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try {
        if (typeof req.body?.model !== 'string') throw new ComfyError('Choose a registered ComfyUI workflow.');
        const engine = await dbGet("SELECT configJson FROM custom_engines WHERE id=? AND provider='comfyui'", [req.body.model]);
        if (!engine) throw new ComfyError('The selected ComfyUI workflow is no longer registered.', 404);
        const { png, promptId, settings } = await generateImage(JSON.parse(engine.configJson).workflow, req.body, controller.signal, await activeOrigin());
        await dbRun("UPDATE custom_engines SET isTested=1 WHERE id=? AND provider='comfyui' AND configJson=?", [req.body.model, engine.configJson]);
        res.set({ 'X-ComfyUI-Job': promptId, 'X-ComfyUI-Settings': JSON.stringify(settings), 'Cache-Control': 'no-store' });
        res.type('png').send(png);
    } catch (err) {
        if (!controller.signal.aborted) handleError(res, err);
    }
});

export default router;

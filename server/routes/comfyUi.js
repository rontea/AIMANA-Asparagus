import express from 'express';
import { dbGet, dbRun } from '../db.js';
import { requireAdmin } from '../middleware.js';
import { ComfyError } from '../services/comfyWorkflow.js';
import { generateImage } from '../services/comfyUi.js';

import { localModelInventory, registerWorkflow, syncLocalModels } from '../services/comfyRegistry.js';

const router = express.Router();
const handleError = (res, err) => err instanceof ComfyError
    ? res.status(err.status).json({ error: err.message })
    : res.safeError(err, 'The local ComfyUI operation failed.');

router.get('/models', requireAdmin, async (_req, res) => {
    try { res.set('Cache-Control', 'no-store').json(await localModelInventory()); }
    catch (err) { handleError(res, err); }
});

router.post('/sync', requireAdmin, async (_req, res) => {
    try { res.json(await syncLocalModels()); }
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
        const { png, promptId, settings } = await generateImage(JSON.parse(engine.configJson).workflow, req.body, controller.signal);
        await dbRun("UPDATE custom_engines SET isTested=1 WHERE id=? AND provider='comfyui' AND configJson=?", [req.body.model, engine.configJson]);
        res.set({ 'X-ComfyUI-Job': promptId, 'X-ComfyUI-Settings': JSON.stringify(settings), 'Cache-Control': 'no-store' });
        res.type('png').send(png);
    } catch (err) {
        if (!controller.signal.aborted) handleError(res, err);
    }
});

export default router;

import test from 'node:test';
import assert from 'node:assert/strict';
import { generateImage } from '../services/comfyUi.js';
import { checkpointWorkflow, inspectWorkflow, loadStarter, prepareWorkflow } from '../services/comfyWorkflow.js';

const starter = await loadStarter();

test('prompt text stays literal and each render gets its own bound inputs', async () => {
    const original = structuredClone(starter);
    const prompt = 'A cup, "blue"\nwith {{seed}} written on it';
    const first = prepareWorkflow(starter, { prompt, negativePrompt: 'fog', seed: '0', width: 768, height: 1024, steps: 9, cfg: 2 });
    const second = prepareWorkflow(starter, { prompt: 'Another cup', seed: 17 });
    assert.equal(first.workflow['6'].inputs.text, prompt);
    assert.equal(first.workflow['7'].inputs.text, 'fog');
    assert.equal(first.workflow['9'].inputs.seed, 0);
    assert.equal(second.workflow['9'].inputs.seed, 17);
    assert.deepEqual(first.settings, { seed: 0, steps: 9, cfg: 2, width: 768, height: 1024 });
    assert.deepEqual(starter, original);
    const classic = prepareWorkflow(checkpointWorkflow(starter, 'custom.safetensors'), { prompt });
    assert.equal(classic.workflow['2'].inputs.ckpt_name, 'custom.safetensors');
    assert.deepEqual(classic.workflow['10'].inputs.vae, ['2', 2]);
});

test('rejects an input connected to a filename, a second output, and non-API exports', async () => {
    const graph = structuredClone(starter);
    graph['2'].inputs.unet_name = ['1', 0];
    assert.throws(() => inspectWorkflow(graph), /matching workflow control/);
    graph['12'] = graph['11'];
    assert.throws(() => inspectWorkflow(graph), /exactly one SaveImage/);
    assert.throws(() => inspectWorkflow({ nodes: [] }), /API format/);
    assert.throws(() => prepareWorkflow(starter, { prompt: 'cup', width: 9999 }), /width/);
});

test('retrieves only the returned job and the designated output node', async (t) => {
    const calls = [];
    const signature = Buffer.from('89504e470d0a1a0a', 'hex');
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const target = new URL(url);
        assert.equal(target.hostname, '127.0.0.1');
        assert.equal(options.redirect, 'error');
        calls.push(target.pathname);
        if (target.pathname === '/prompt') return Response.json({ prompt_id: 'job-a' });
        if (target.pathname === '/history/job-a') return Response.json({
            'job-a': { outputs: { '11': { images: [{ type: 'output', subfolder: '', filename: 'expected.png' }] } } },
            'job-b': { outputs: { '11': { images: [{ type: 'output', filename: 'other.png' }] } } }
        });
        assert.equal(target.searchParams.get('filename'), 'expected.png');
        return new Response(signature);
    });
    const image = await generateImage(starter, { prompt: 'cup' });
    assert.deepEqual(calls, ['/prompt', '/history/job-a', '/view']);
    assert.equal(image.promptId, 'job-a');
    assert.deepEqual(image.png, signature);
});

test('surfaces a failed job without trying to read an image or resubmitting', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
        if (new URL(url).pathname === '/prompt') return Response.json({ prompt_id: 'failed' });
        return Response.json({ failed: { status: { status_str: 'error' } } });
    });
    await assert.rejects(generateImage(starter, { prompt: 'cup' }), /could not generate/);
    assert.equal(fetch.mock.callCount(), 2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { generateImage } from '../services/comfyUi.js';
import { checkpointWorkflow, inspectWorkflow, loadQwenStarter, loadStarter, prepareWorkflow } from '../services/comfyWorkflow.js';

const starter = await loadStarter();

test('Qwen Image 2.1 uses 25 sampling steps and CFG 1 when the caller leaves them unset', async () => {
    const qwen = await loadQwenStarter();
    const { workflow, settings } = prepareWorkflow(qwen, { prompt: 'A red cup' });
    assert.equal(workflow['9'].inputs.steps, 25);
    assert.equal(workflow['9'].inputs.cfg, 1);
    assert.equal(settings.steps, 25);
    assert.equal(settings.cfg, 1);
});

test('reports an unreachable ComfyUI server as a useful service error', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
    await assert.rejects(generateImage(starter, { prompt: 'cup' }), error => {
        assert.equal(error.status, 503);
        assert.match(error.message, /Cannot reach ComfyUI/);
        return true;
    });
});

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

const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
const pngFrame = Buffer.concat([Buffer.from('0000000100000002', 'hex'), png]);

async function mockComfyStream(t, onPrompt) {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/ws' });
    t.after(() => {
        for (const socket of server.clients) socket.terminate();
        return new Promise(resolve => server.close(resolve));
    });
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const oldUrl = process.env.COMFYUI_URL;
    process.env.COMFYUI_URL = origin;
    t.after(() => {
        if (oldUrl === undefined) delete process.env.COMFYUI_URL;
        else process.env.COMFYUI_URL = oldUrl;
    });
    const connection = once(server, 'connection');
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        const target = new URL(url);
        assert.equal(target.origin, origin);
        assert.equal(options.redirect, 'error');
        calls.push(target.pathname);
        if (target.pathname === '/object_info/SaveImageWebsocket') return Response.json({ SaveImageWebsocket: {} });
        if (target.pathname === '/upload/image') {
            assert.equal(options.body.get('type'), 'temp');
            assert.equal(options.body.get('subfolder'), 'aimana-references');
            const filename = options.body.get('image').name;
            assert.match(filename, /^aimana-[a-f0-9]{64}\.png$/);
            return Response.json({ name: filename, type: 'temp', subfolder: 'aimana-references' });
        }
        assert.equal(target.pathname, '/prompt');
        const [socket, upgrade] = await connection;
        const { client_id, prompt } = JSON.parse(options.body);
        assert.ok(client_id);
        assert.equal(client_id, new URL(upgrade.url, origin).searchParams.get('clientId'));
        assert.deepEqual(prompt['11'], { class_type: 'SaveImageWebsocket', inputs: { images: ['10', 0] } });
        onPrompt(socket, prompt);
        return Response.json({ prompt_id: 'job-a' });
    });
    return calls;
}

const sendExecuting = (socket, node, promptId = 'job-a') => socket.send(JSON.stringify({
    type: 'executing', data: { node, prompt_id: promptId }
}));

test('streams the designated node PNG without submitting a disk writer or reading a file from ComfyUI', async (t) => {
    const calls = await mockComfyStream(t, socket => {
        sendExecuting(socket, '9');
        socket.send(Buffer.concat([pngFrame, Buffer.from('sampler preview')]));
        sendExecuting(socket, '11');
        socket.send(pngFrame);
        sendExecuting(socket, null);
    });
    const image = await generateImage(starter, { prompt: 'cup', seed: 42 });
    assert.deepEqual(calls, ['/object_info/SaveImageWebsocket', '/prompt']);
    assert.equal(image.promptId, 'job-a');
    assert.equal(image.settings.seed, 42);
    assert.deepEqual(image.png, png);
});

test('Qwen attaches temporary references in slot order and uses the first image canvas', async (t) => {
    const qwen = await loadQwenStarter();
    const calls = await mockComfyStream(t, (socket, prompt) => {
        const encoder = prompt['5'].inputs;
        assert.deepEqual(encoder.vae, ['4', 0]);
        assert.deepEqual(prompt['9'].inputs.latent_image, ['5', 2]);
        const firstLoader = prompt[encoder['images.image_1'][0]];
        const secondLoader = prompt[encoder['images.image_2'][0]];
        assert.equal(firstLoader.class_type, 'LoadImage');
        assert.equal(secondLoader.class_type, 'LoadImage');
        assert.match(firstLoader.inputs.image, /^aimana-references\/aimana-\w+\.png \[temp\]$/);
        assert.notEqual(firstLoader.inputs.image, secondLoader.inputs.image);
        sendExecuting(socket, '11');
        socket.send(pngFrame);
        sendExecuting(socket, null);
    });
    const prefix = 'data:image/png;base64,';
    const out = await generateImage(qwen, { prompt: 'Edit <image1> using <image2>', referenceImages: [
        prefix + png.toString('base64'), prefix + Buffer.concat([png, Buffer.from([1])]).toString('base64')
    ] });
    assert.equal(out.settings.referenceImageCount, 2);
    assert.deepEqual(calls, ['/object_info/SaveImageWebsocket', '/upload/image', '/upload/image', '/prompt']);
});

test('rejects references on a text-only graph and rejects image URLs before talking to ComfyUI', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected request'); });
    const data = 'data:image/png;base64,' + png.toString('base64');
    await assert.rejects(generateImage(starter, { prompt: 'cup', referenceImages: [data] }), /does not accept reference images/);
    await assert.rejects(generateImage(await loadQwenStarter(), { prompt: 'cup', referenceImages: ['https://example.test/image.png'] }), /PNG, JPEG, or WebP/);
    assert.equal(fetch.mock.callCount(), 0);
});

test('rejects an image belonging to a different job', async (t) => {
    await mockComfyStream(t, socket => {
        sendExecuting(socket, '11', 'job-b');
        socket.send(pngFrame);
        sendExecuting(socket, null, 'job-b');
    });
    await assert.rejects(generateImage(starter, { prompt: 'cup' }), /different job/);
});

test('surfaces a failed job without resubmitting', async (t) => {
    const calls = await mockComfyStream(t, socket => socket.send(JSON.stringify({
        type: 'execution_error', data: { prompt_id: 'job-a' }
    })));
    await assert.rejects(generateImage(starter, { prompt: 'cup' }), /could not generate/);
    assert.deepEqual(calls, ['/object_info/SaveImageWebsocket', '/prompt']);
});

test('requires the streaming node before queueing a job', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
    await assert.rejects(generateImage(starter, { prompt: 'cup' }), /Enable the Save Image \(Websocket\) node/);
    assert.equal(fetch.mock.callCount(), 1);
});

test('closes the job socket when the AIMANA request is cancelled', async (t) => {
    const controller = new AbortController();
    let closed;
    await mockComfyStream(t, socket => {
        closed = once(socket, 'close');
        controller.abort();
    });
    await assert.rejects(generateImage(starter, { prompt: 'cup' }, controller.signal), { name: 'AbortError' });
    await closed;
});

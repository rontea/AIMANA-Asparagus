import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBetaRelease } from '../services/betaReleases.js';

const response = (items, link = '') => ({ ok: true, headers: new Headers({ link }), json: async () => items });

test('selects the highest published numeric beta release and compares numeric versions', async () => {
    const fetcher = async () => response([
        { tag_name: 'v0.16.9', prerelease: true, draft: false },
        { tag_name: 'v0.16.103', prerelease: true, draft: false },
        { tag_name: 'v0.99.0', prerelease: false, draft: false },
        { tag_name: 'v9.0.0', prerelease: true, draft: true },
        { tag_name: 'not-a-version', prerelease: true, draft: false }
    ]);
    const result = await checkBetaRelease('0.16.99', fetcher);
    assert.equal(result.updateAvailable, true);
    assert.deepEqual(result.release, { version: '0.16.103', url: 'https://github.com/rontea/AIMANA-Asparagus/releases/tag/v0.16.103' });
    assert.equal((await checkBetaRelease('0.16.104', fetcher)).updateAvailable, false);
});

test('finds releases on subsequent pages and handles an empty beta channel', async () => {
    let calls = 0;
    const result = await checkBetaRelease('1.0.0', async () => {
        calls++;
        return calls === 1 ? response([], '<https://api.github.com/next>; rel="next"') : response([{ tag_name: 'v1.0.1', prerelease: true }]);
    });
    assert.equal(calls, 2);
    assert.equal(result.updateAvailable, true);
    assert.equal((await checkBetaRelease('1.0.0', async () => response([]))).release, null);
});

test('reports network and invalid-version failures rather than claiming no update', async () => {
    await assert.rejects(() => checkBetaRelease('dev', async () => response([])));
    await assert.rejects(() => checkBetaRelease('1.0.0', async () => ({ ok: false })));
    await assert.rejects(() => checkBetaRelease('1.0.0', async () => response({}, '')));
});

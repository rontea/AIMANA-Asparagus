import test from 'node:test';
import assert from 'node:assert/strict';
import { isInitialSetupWindowOpen, verifyInstallSetupToken } from '../utils/installSetupAccess.js';

test('installer setup access requires a configured high-entropy token and closes at finalization', () => {
    const previousToken = process.env.INSTALL_SETUP_TOKEN;
    process.env.INSTALL_SETUP_TOKEN = 'test-only-setup-token-with-more-than-32-characters';
    try {
        assert.equal(verifyInstallSetupToken('test-only-setup-token-with-more-than-32-characters'), 'valid');
        assert.equal(verifyInstallSetupToken('wrong-token'), 'invalid');
        assert.equal(verifyInstallSetupToken(undefined), 'invalid');
        assert.equal(verifyInstallSetupToken('short'), 'invalid');

        assert.equal(isInitialSetupWindowOpen({
            installer: { finalizedAt: null },
            capabilities: { allowAdminBootstrap: true }
        }), true, 'clean installs can be set up with the token');
        assert.equal(isInitialSetupWindowOpen({
            installer: { finalizedAt: null, runtimeConfigSetupPending: true },
            capabilities: { allowAdminBootstrap: false }
        }), true, 'Full Baseline migration can finish destination setup');
        assert.equal(isInitialSetupWindowOpen({
            installer: { finalizedAt: Date.now(), runtimeConfigSetupPending: false },
            capabilities: { allowAdminBootstrap: false }
        }), false, 'finalized installs close the setup window');
    } finally {
        if (previousToken === undefined) delete process.env.INSTALL_SETUP_TOKEN;
        else process.env.INSTALL_SETUP_TOKEN = previousToken;
    }
});

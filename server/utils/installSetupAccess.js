import crypto from 'crypto';

const MIN_SETUP_TOKEN_LENGTH = 32;

export const isInitialSetupWindowOpen = (snapshot) => (
    !snapshot?.installer?.finalizedAt
    && (
        snapshot?.capabilities?.allowAdminBootstrap === true
        || !!snapshot?.installer?.bootstrapCompletedAt
        || snapshot?.installer?.runtimeConfigSetupPending === true
    )
);

export const verifyInstallSetupToken = (providedToken) => {
    const configuredToken = String(process.env.INSTALL_SETUP_TOKEN || '').trim();
    if (configuredToken.length < MIN_SETUP_TOKEN_LENGTH) return 'not-configured';
    if (typeof providedToken !== 'string') return 'invalid';

    const expected = Buffer.from(configuredToken, 'utf8');
    const provided = Buffer.from(providedToken.trim(), 'utf8');
    if (expected.length !== provided.length) return 'invalid';
    return crypto.timingSafeEqual(expected, provided) ? 'valid' : 'invalid';
};

export const requireInstallSetupToken = (req, res, next) => {
    const result = verifyInstallSetupToken(req.get('x-install-setup-token'));
    if (result === 'not-configured') {
        return res.status(503).json({
            error: 'Installer setup access is not configured. An operator must configure INSTALL_SETUP_TOKEN on the server and restart the app.'
        });
    }
    if (result !== 'valid') {
        return res.status(403).json({ error: 'A valid installer setup token is required.' });
    }
    return next();
};

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import Settings from './Settings';

const mockNavigate = vi.fn();
const mockGetUser = vi.fn();
const mockGetSettings = vi.fn();
const mockUseAppUpdate = vi.fn();
const mockGetBetaRelease = vi.fn();

vi.mock('react-router', () => ({
    useNavigate: () => mockNavigate
}));

vi.mock('../services/privilegedAuth', () => ({
    privilegedAuth: {
        isAuthorized: vi.fn(() => true),
        authenticate: vi.fn()
    }
}));

vi.mock('../services/api', () => ({
    api: {
        app: { getBetaRelease: () => mockGetBetaRelease() },
        auth: {
            getUser: () => mockGetUser()
        },
        settings: {
            get: () => mockGetSettings(),
            update: vi.fn(),
            verifyTotp: vi.fn(),
            verifyPin: vi.fn()
        }
    }
}));

vi.mock('../hooks/useAppUpdate', () => ({
    useAppUpdate: () => mockUseAppUpdate()
}));

vi.mock('../components/settings/AuthenticatorSection', () => ({
    AuthenticatorSection: () => <div>Authenticator Section</div>
}));

vi.mock('../components/settings/ProtectionSection', () => ({
    ProtectionSection: () => <div>Protection Section</div>
}));

vi.mock('../components/settings/UserSection', () => ({
    UserSection: () => <div>Users Section</div>
}));

vi.mock('../components/settings/PolicySection', () => ({
    PolicySection: () => <div>Policies Section</div>
}));

vi.mock('../components/settings/LicenseSection', () => ({
    LicenseSection: () => <div>License Section</div>
}));

vi.mock('../components/settings/VoiceSection', () => ({
    VoiceSection: () => <div>Voice Reader Section</div>
}));

vi.mock('../components/settings/VerificationOverlay', () => ({
    VerificationOverlay: () => null
}));

vi.mock('../components/SecurityChallengeModal', () => ({
    default: () => <div>Security Challenge</div>
}));

describe('Settings update section', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetSettings.mockResolvedValue({
            isTwoFactorEnabled: false,
            isTwoFactorLoginEnabled: false,
            isTwoFactorRequiredForDelete: true,
            maxUsers: 5,
            inactivityTimeout: 0,
            aiEngines: [],
            isPinProtectionEnabled: false,
            isItemProtectionEnabled: false,
            bulkLimit: 8,
            manualPollenHourlyRate: 0.15,
            defaultReadAloudVoiceURI: '',
            defaultReadAloudVoiceName: ''
        });
        mockUseAppUpdate.mockReturnValue({
            currentVersion: '0.16.99-dev',
            latestVersion: '0.16.99',
            checkedAt: Date.now(),
            isChecking: false,
            updateAvailable: true,
            error: null,
            refresh: vi.fn()
        });
    });

    it('shows the client update nav item and section for the super user above About AIMANA', async () => {
        mockGetUser.mockReturnValue({
            id: 'admin-root',
            role: 'admin',
            name: 'Root',
            email: 'root@aimana.local'
        });

        render(<Settings />);

        const clientUpdateMatches = await screen.findAllByText('Client Update');
        expect(clientUpdateMatches.length).toBeGreaterThanOrEqual(2);
        expect(screen.getByText('About AIMANA')).toBeInTheDocument();

        const sectionHeading = clientUpdateMatches[1];
        const aboutHeading = screen.getByText('About AIMANA');
        const position = sectionHeading.compareDocumentPosition(aboutHeading);

        expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('hides the client update nav item and section for non-super users', async () => {
        mockGetUser.mockReturnValue({
            id: 'admin-1',
            role: 'admin',
            name: 'Admin',
            email: 'admin@aimana.local'
        });

        render(<Settings />);

        await waitFor(() => {
            expect(screen.getByText('About AIMANA')).toBeInTheDocument();
        });

        expect(screen.queryByText('Client Update')).not.toBeInTheDocument();
    });

    it('checks published beta releases and keeps browser reload separate', async () => {
        mockGetUser.mockReturnValue({ id: 'admin-root', role: 'admin' });
        mockGetBetaRelease.mockResolvedValue({ installedVersion: '0.16.101', checkedAt: Date.now(), release: { version: '0.16.103', url: 'https://github.com/rontea/AIMANA-Asparagus/releases/tag/v0.16.103' }, updateAvailable: true });
        render(<Settings />);
        fireEvent.click(await screen.findByRole('button', { name: 'Check Update' }));
        expect(await screen.findByText(/Latest published beta: v0.16.103/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'View release notes on GitHub' })).toHaveAttribute('href', expect.stringContaining('/releases/tag/v0.16.103'));
        expect(screen.getByRole('button', { name: 'Reload browser' })).toBeInTheDocument();
    });

    it('shows a release check failure instead of an up-to-date result', async () => {
        mockGetUser.mockReturnValue({ id: 'admin-root', role: 'admin' });
        mockGetBetaRelease.mockRejectedValue(new Error('Network unavailable'));
        render(<Settings />);
        fireEvent.click(await screen.findByRole('button', { name: 'Check Update' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');
    });
});

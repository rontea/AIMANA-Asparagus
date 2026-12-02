const RELEASES_URL = 'https://api.github.com/repos/rontea/AIMANA-Asparagus/releases';
const RELEASES_PAGE = 'https://github.com/rontea/AIMANA-Asparagus/releases/tag/';

// Beta releases use a prerelease flag and a plain vMAJOR.MINOR.PATCH tag.
export const parseReleaseVersion = (value) => {
    const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value || '');
    if (!match) return null;
    const parts = match.slice(1).map(Number);
    return parts.every(Number.isSafeInteger) ? parts : null;
};

export const compareReleaseVersions = (left, right) => {
    for (let i = 0; i < 3; i += 1) {
        if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
    }
    return 0;
};

export const checkBetaRelease = async (installedVersion, fetchImpl = fetch) => {
    const installed = parseReleaseVersion(installedVersion);
    if (!installed) throw new Error('The installed AIMANA version cannot be compared with beta releases.');
    let latest = null;
    // Bound network and memory use; refuse an incomplete result instead of claiming it is current.
    for (let page = 1; page <= 10; page += 1) {
        const response = await fetchImpl(`${RELEASES_URL}?per_page=100&page=${page}`, {
            headers: { 'User-Agent': 'AIMANA-beta-release-check', Accept: 'application/vnd.github+json' },
            signal: AbortSignal.timeout(10000), redirect: 'error'
        });
        if (!response.ok) throw new Error('GitHub release check failed. Please try again later.');
        const releases = await response.json();
        if (!Array.isArray(releases)) throw new Error('GitHub returned an invalid release list.');
        for (const release of releases) {
            if (release?.draft || release?.prerelease !== true || typeof release.tag_name !== 'string') continue;
            const version = parseReleaseVersion(release.tag_name);
            if (version && (!latest || compareReleaseVersions(version, latest.parts) > 0)) {
                latest = { parts: version, tag: release.tag_name };
            }
        }
        const hasNext = /<[^>]+>;\s*rel="next"/.test(response.headers.get('link') || '');
        if (!hasNext) {
            return {
                installedVersion,
                checkedAt: Date.now(),
                release: latest ? { version: latest.parts.join('.'), url: RELEASES_PAGE + encodeURIComponent(latest.tag) } : null,
                updateAvailable: latest ? compareReleaseVersions(latest.parts, installed) > 0 : false
            };
        }
    }
    throw new Error('The beta release list is too large to check safely.');
};

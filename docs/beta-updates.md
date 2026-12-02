# Beta release checks and manual upgrades

In Settings, the super user can select **Check Update** to compare the running server's version with published beta releases. This is a release notification, not an installer: upgrading the AIMANA server remains a manual operation. **Reload browser** separately refreshes the browser after the server has already been updated.

The check contacts the public GitHub API from the AIMANA server. It uses published releases marked **pre-release** in `rontea/AIMANA-Asparagus` and accepts numeric tags such as `v0.16.104` or `0.16.104`. It selects the highest version, not the most recently published release. Drafts, standard releases and tags such as `v0.16.104-beta.1` are ignored. The server needs outbound HTTPS access to `api.github.com`; offline access, API limits or other errors are shown as a failed check. Release notes open on GitHub. No GitHub token or update toggle is required; the external check occurs when the button is pressed.

## Publishing a beta release

1. Merge and test the desired code on beta, and update the version in the package manifests, changelog and release documentation. The tag must match the `package.json` version in that release.
2. Create a GitHub Release in `rontea/AIMANA-Asparagus` for that exact tested commit, using its numeric tag, for example `v0.16.104`. Include manual upgrade and compatibility notes. Mark it **pre-release** and publish it; a branch merge or a draft alone will not be detected.
3. From an updater-enabled installation with an older version, select **Check Update** and confirm the version and release notes link. An installation at or above that version should report no newer beta.

Existing beta installations first need a one-time manual upgrade to a release containing this checker. Until then their old Check Update only compares their browser and local server. Publishing a release does not install anything on their machines.

## Manually upgrading a Git checkout

The following is for an installation made from this Git repository. For other deployment types, use the operator's deployment procedure. Review the release notes and local changes first; do not discard local changes to force an update.

1. Stop AIMANA and confirm the server process has exited. Make and verify a separate backup of `storage/` (including the SQLite database, any WAL/SHM files and uploads), `.env`, extension configuration and other user-managed data. Keep the backup in a private location outside the checkout.
2. In the AIMANA directory, run `git status`. Resolve or safely preserve any local changes. Fetch the specific published tag shown on its GitHub release, then check out that exact tag, replacing the example below with the actual tag:

   ```powershell
   git fetch origin tag v0.16.104
   git checkout --detach v0.16.104
   npm run upgrade:app
   ```

   This leaves the checkout in detached HEAD state at the release. The upgrade script makes an additional backup and installs dependencies and builds the frontend; it does not download the release or restart the server. If a command fails, stop and resolve the error before starting AIMANA.
3. Restart the server using the installation's normal method (for example, `npm start` for a direct production installation). Sign in, verify the reported server version, projects and representative files, and reconnect the browser. Keep the backup until the upgraded installation has been verified.
4. If the new release does not work, stop the server and follow the release's recovery instructions. A database migration may require restoring the matching pre-upgrade database and files alongside the old application; changing the Git version alone is not always a safe rollback.

ComfyUI and its models remain separately installed and managed. Follow [the ComfyUI guide](./comfyui.md) for setup and compatibility.

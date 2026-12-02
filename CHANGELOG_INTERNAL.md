# Internal Development Changelog

Internal architectural notes, engineering specifications, and technical implementation details for **AIMANA Asparagus**.

For user-facing release notes and high-level feature summaries, see [CHANGELOG.md](./CHANGELOG.md).

---

## [0.16.104] - 2026-12-03

### Beta Release Discovery
- Add a super-user-only server endpoint that checks published GitHub prereleases with numeric version tags and compares them with the installed package version. The UI separates release discovery from the existing browser/server version check; it does not install updates. Document publication, bootstrap and manual upgrades.

### Qwen Reference Preparation
- Detect reference MIME types from image signatures before archive upload and generation. Resize oversized inputs as PNG while preserving aspect ratio and transparency; allocate the 20 MB run budget across selected references without changing stored project assets. Keep backend validation limits in place.

### ComfyUI Connection Removal
- Provide an administrator-only transactional operation to remove the saved connection and registered ComfyUI workflows, without deleting model files or archived assets. Clear the client registry after confirmation.

### Version Alignment
- Set the package and lockfile versions and README to `0.16.104`; application version reporting reads the package version.

## [0.16.103] - 2026-11-27

### Qwen Reference Workflow Slots
- Treat existing native `TextEncodeQwenImage21` `images.image_1` through `images.image_16` inputs as compatible reference targets, so saved workflows with visible empty reference sockets retain the AIMANA upload control.
- Clear imported image sockets before each run and inject the selected AIMANA references only when enabled; detect Qwen models from registry metadata or model identity so stale feature flags do not hide the upload control.
- Render the shared `ArtifactSelectorModal` through `document.body` so its fixed viewport overlay is not constrained by transformed or overflow-hidden Lab modals.
- Wrap Neural Ingest filters and constrain the artifact grid to the available width; contain portrait previews so the full reference remains visible.

### ComfyUI Image Delivery
- Substitute `SaveImageWebsocket` for the registered workflow's `SaveImage` node on submission. Use one WebSocket per job and validate the PNG, output node, and job ID before handing the image to AIMANA's archive flow.

### Bulk Studio ComfyUI Fix
- Route `comfyui` models in `useBulkStudio` through `generateLocalComfyImage`, forwarding controls and the task abort signal. Preserve returned job/settings metadata and actual seed; bypass pollen accounting for local generation.
- Replace the undefined `port` reference in the ComfyUI connection error handler with configuration guidance.
- Add regression coverage for ComfyUI endpoint routing, archive metadata, cancellation, unchanged Pollinations generation/accounting, and backend connection failures.

### Application Version
- Bump `package.json` and the root entries in `package-lock.json` to `0.16.103`. `/api/app/version`, installer status, admin snapshots, and backup summaries read this value from `package.json`, so they report the same system version without separate constants.
- Show the current version in the repository README and record the `0.16.103` release in the public changelog.

## [0.16.102] - 2026-11-26 (Release Commit: [`9159de6`](https://github.com/rontea/AIMANA-Asparagus/commit/9159de6))

### Features and Functionality

- **ComfyUI Checkpoint Hub Integration**: Discover local model files and register supported Z-Image Turbo, Qwen Image 2.1, checkpoint, and imported API workflows with a distinct ComfyUI origin for filtering.
- **AIMANA-to-ComfyUI Generation Bridge**: Bind the positive and negative prompts, dimensions, seed, steps, and CFG into the registered API graph, submit it through ComfyUI's local server API, and retrieve the Save Image result for the matching job.
- **Neural Archive Persistence**: Return the generated PNG to AIMANA and save it in the user's Neural Archive with the selected workflow, prompts, job ID, and connected settings.
- **Portable ComfyUI Endpoint**: Support a server-configured `COMFYUI_URL` HTTP(S) origin while retaining `COMFYUI_PORT` and the same-host `127.0.0.1:8188` default.
- **First-Run Setup Token Gate**: Secured unfinalized first-run setup and Full Baseline migration behind `INSTALL_SETUP_TOKEN`. Remote networks can no longer execute installer mutations, migrate databases, or bootstrap administrators without holding a server-generated high-entropy credential.
- **Granular Project and User Upload Authorization**: Upgraded `/storage/uploads` and `/uploads` static file mounts with dynamic ownership resolution (`authorizeUploadRequest`). Requested files are mapped to revision assets, secondary files, reference assets, chat items, or per-user session attachments; unauthorized users receive 403, and unmapped/orphaned assets receive 404 by default.
- **Safe Route Error Masking**: Bound `safeRouteErrors` middleware to standard Express JSON handlers, intercepting 500/502 errors and replacing raw internal exception messages, database queries, and filesystem traces with safe generic error messages.
- **System Audit Log Redaction**: Automated sanitization in `server/db/logger.js` to strip API keys, tokens, session secrets, prompts, and email addresses from persistent audit records.

### Code and Architecture

- **`server/services/comfyWorkflow.js` and `server/services/comfyUi.js`**: Validate API-format text-to-image graphs, bind AIMANA controls, submit prompt jobs, poll job-specific history, and fetch the designated PNG output.
- **`server/routes/comfyUi.js` and `server/services/comfyRegistry.js`**: Provide authenticated generation, model discovery, workflow import, and Checkpoint Hub synchronization routes and persistence.
- **`services/comfyUiService.ts` and `hooks/useAiGeneration.ts`**: Send AIMANA Lab controls to the backend, receive the PNG, and persist the image and ComfyUI generation metadata in the Neural Archive.
- **`public/comfyui/` and `components/hub/ComfyUiDialog.tsx`**: Supply the AIMANA Input node and frontend lock extension, starter API workflows, and local ComfyUI setup and sync UI.
- **`components/project/lab/ModelSelector/`**: Add a ComfyUI origin filter and avoid caching stale results from out-of-order registry requests.
- **`server/utils/installSetupAccess.js`**: Centralized setup token validation middleware (`requireInstallSetupAccess`), token generation, timing-safe string comparison, and automatic removal from `.env` on installation finalization.
- **`scripts/setup-access-token.mjs` & `package.json`**: CLI tool to inspect or generate an `INSTALL_SETUP_TOKEN` directly via `npm run setup:token`.
- **`server/utils/uploadAccess.js`**: Core authorization middleware inspecting the database to verify:
  - Revision primary and secondary files belong to an accessible project.
  - Reference assets belong to an accessible project.
  - Chat item attachments belong to an accessible project.
  - Chat session attachments belong to the requesting authenticated user.
  - Prompt Manager staging assets belong to the requesting user.
- **`index.js`**: Injected `safeRouteErrors` early in the Express middleware chain, and attached `authorizeUploadRequest` to `/storage/uploads` and `/uploads`.
- **`server/middleware.js`**: Added `safeRouteErrors` middleware intercepting `res.status(500)` and `res.status(502)` calls to strip sensitive error details while preserving intentional 4xx client validation errors.
- **`server/db/logger.js`**: Extended logger normalization to scrub credentials and PII from log payloads.
- **`server/routes/*.js`**: Updated route handlers (`admin.js`, `app.js`, `auth.js`, `chat-items.js`, `chat-memory.js`, `chat-sessions.js`, `errors.js`, `items.js`, `projects.js`, `proxy.js`, `revisions.js`, `settings.js`, `ragIndexService.js`) to adhere to sanitized error logging and safe status code propagation.
- **`pages/Install.tsx` & `services/api/app.ts`**: Integrated "Unlock first-run setup" card in the installer UI, persisting token in session state and sending `X-Install-Setup-Token` header for mutation requests.

### Security and Safety Boundaries

- **First-Run Network Claiming**: Instances exposed to untrusted networks during setup cannot be claimed by unauthorized parties.
- **Cross-Tenant Asset Isolation**: Signed-in users cannot access other users' chat attachments or files belonging to projects they lack permission to view, even if the exact URL or filename is known or guessed.
- **Internal Exception Suppression**: Database syntax errors, table names, file paths, and upstream API keys are barred from reaching client JSON responses on 500/502 errors.
- **Credential & PII Redaction in Logs**: Sensitive values such as API tokens, user prompts, and email addresses are masked prior to writing to `system_events`.

### Tests and Validation

- **ComfyUI Workflow Tests**:
  - [`server/tests/comfyUi.test.mjs`](./server/tests/comfyUi.test.mjs): Covers control binding, supported workflow validation, job-specific output retrieval, and generation failure handling.
- **Model Registry Cache Test**:
  - [`components/project/lab/ModelSelector/registry/cache.test.ts`](./components/project/lab/ModelSelector/registry/cache.test.ts): Covers cache invalidation when an earlier registry request resolves after a forced refresh.
- **Install Setup Access Tests**:
  - [`server/tests/installSetupAccess.test.mjs`](./server/tests/installSetupAccess.test.mjs): Validates token requirement, header parsing, timing-safe comparisons, and lifecycle cleanup.
- **Upload Access Authorization Tests**:
  - [`server/tests/uploadAccess.test.mjs`](./server/tests/uploadAccess.test.mjs): Validates project membership scoping, chat session ownership scoping, and denial of unknown/orphaned upload paths.
- **Audit Logger Redaction Tests**:
  - [`server/tests/logger.audit-normalization.test.mjs`](./server/tests/logger.audit-normalization.test.mjs): Validates scrubbing of credentials, prompts, and email addresses.
- **Installer UI Integration Tests**:
  - [`pages/Install.test.tsx`](./pages/Install.test.tsx) and [`App.install.test.tsx`](./App.install.test.tsx): Validated end-to-end installer flow with setup token support.

### Files Changed

- `scripts/setup-access-token.mjs` — Setup access token generator CLI.
- `server/utils/installSetupAccess.js` — Token generation, verification, and `.env` cleanup utility.
- `server/utils/uploadAccess.js` — Database-backed upload authorization middleware.
- `server/tests/installSetupAccess.test.mjs` — Setup access token unit tests.
- `server/tests/uploadAccess.test.mjs` — Upload authorization unit tests.
- `server/middleware.js` — Safe route error interceptor middleware.
- `index.js` — Express pipeline wiring for safe route errors and upload authorization.
- `server/db/logger.js` — Sensitive data redaction for audit logging.
- `server/routes/*.js` — Error handling updates across server routes.
- `pages/Install.tsx` — Setup token unlock UI card.
- `services/api/app.ts` & `types.ts` — API client headers and types for setup token.
- `docs/environment.md` & `docs/installation.md` & `README.md` — Setup token documentation.

- `docs/comfyui.md`, `docs/environment.md`, `docs/README.md`, and `README.md` - Local ComfyUI setup and portable endpoint documentation.
- `package.json` and `package-lock.json` - Application version `0.16.102`.
- `CHANGELOG.md` and `CHANGELOG_INTERNAL.md` - Public release notes and implementation record.

---

## [0.16.101] - 2026-10-29 (Release Commit: [`5c0f571`](https://github.com/rontea/AIMANA-Asparagus/commit/5c0f571))

### Features and Functionality

- **Installer Full Baseline Migration**: Implemented end-to-end workspace restoration during the initial setup workflow at `/install` via `POST /api/app/bootstrap/migrate`. Administrators can upload an existing Full Baseline ZIP archive (SQLite database snapshot + uploaded media) up to 1 GB directly into an uninitialized installation.
- **Dynamic Clean-State Verification**: Added `allowBackupMigration` capability gate in `server/utils/installStatus.js`, ensuring migrations are only offered when the destination instance is in a pristine state (no registered users, no admin, no workspace assets, and unfinalized installer state).
- **Interactive Migration UI & Reporting**: Added a dedicated "Migrate from a Full Baseline" section in `pages/Install.tsx` featuring confirmation modals, progress state handling, and a post-migration report card detailing rows touched, uploads extracted, source engine version, and warnings.
- **Concurrency Mutation Lockout**: Integrated a router-level locking mechanism (`installBackupMigrationInProgress`) in `server/routes/app.js` that rejects concurrent mutation requests with `409 Conflict` while a migration is in progress.
- **Sensitive Data Exposure Containment**: Shielded server-side credentials and system details from client discovery by scoping Vite bundle defines, delegating Google AI operations to backend proxy endpoints, protecting static uploads behind authentication, masking installer status diagnostics, and suppressing raw exception output from unhandled error responses.
- **Branch Lifecycle**: Merged and consolidated feature and security hardening branch `dev/migration` into `beta`.

### Code and Architecture

- **`vite.config.ts`**: Replaced arbitrary `process.env` expansion with an explicit allowlist containing only browser-facing keys (`GOOGLE_CLIENT_ID`, `GOOGLE_API_KEY`), preventing build-time inlining of server secrets into public bundles.
- **`server/routes/proxy.js`**: Added authenticated `POST /api/proxy/google/generate` utilizing the server-side `@google/genai` client and private `API_KEY`.
- **`services/geminiService.ts` & `hooks/useAiGeneration.ts`**: Re-routed Google Gemini generation, image synthesis, audio/speech generation, and asset analysis through the authenticated `/api/proxy/google/generate` proxy route.
- **`index.js`**: Bound `requireAuth` middleware to `/storage/uploads` and `/uploads` static file mounts to block anonymous file enumeration.
- **`server/middleware.js`**: Refactored `globalErrorHandler` to respond with a generic `Internal server error` and opaque `eventId` instead of forwarding `err.message` to clients.
- **`server/utils/installStatus.js` & `server/utils/installerConfig.js`**: Omitted administrator identities and local filesystem paths from public setup status and summary payloads, while fully masking runtime credential values.
- **`server/utils/backupRestore.js`**: Extracted and centralized shared backup/restore primitives previously coupled to `server/routes/admin.js`:
  - `parseBackupBundle` & `parseInstallBackupBundle`: Ingestion of full and incremental ZIP archives using `JSZip` and streaming `yauzl`.
  - `asTableMap`: Strict manifest validation and schema data-structure extraction.
  - `orderTableNames`: Dependency-ordered topological priority table sequencing to maintain foreign-key integrity during inserts.
  - `getTableColumns`: PRAGMA table inspection avoiding column-mismatch insert errors across version boundaries.
  - `resolveSafeUploadTarget`: Path traversal (ZipSlip) defense ensuring extract targets never escape `storage/uploads/`.
  - `applyManifestFull` & `restoreUploadsFromZip`: Batch insertion and binary extraction routines.
  - `restoreFullBackupForInstall`: Specialized installer orchestration that cleanses old sessions (`auth_sessions`) and updates system events.
- **`server/routes/app.js`**:
  - Configured disk-backed `multer` temporary storage (`storage/.install-upload-*`) to stream large archives to disk rather than holding 1 GB in Node heap memory.
  - Added connection abort/finish handlers (`cleanupMigrationUpload`) to guarantee cleanup of temporary upload folders.
- **`server/routes/admin.js`**: Refactored admin `/system/restore` and `/system/backup/create` to consume shared utilities from `backupRestore.js`, removing duplicated table sorting, manifest parsing, and extraction logic.
- **`server/utils/installStatus.js`**: Added SQLite query `SELECT COUNT(*) as count FROM users` to verify empty state and wired `allowBackupMigration` into `InstallStatus.capabilities`.
- **`services/api/app.ts` & `types.ts`**: Declared `InstallBackupMigrationResult` interface and `app.migrateFromFullBackup` API client method.
- **`docs/environment.md`**: Created comprehensive environment variable reference covering runtime, security, provider keys, search modes, and ingestion boundaries.
- **`docs/migration.md`**: Created operational runbook covering installer migration prerequisites, 1 GB size boundaries, zero-downtime offline SQLite cutover, and multi-file incremental restore chains.

### Security and Safety Boundaries

- **Frontend Secret Isolation**: Only explicitly vetted browser keys (`GOOGLE_CLIENT_ID`, `GOOGLE_API_KEY`) are exposed to client code; `API_KEY`, `AUTH_SECRET`, and other server secrets remain strictly on the backend.
- **Upload Endpoint Authentication**: Protected `/storage/uploads` and `/uploads` static file middleware in `index.js` with `requireAuth` to prevent unauthenticated file enumeration.
- **Installer Diagnostics Redaction**: Sanitized installer status responses in `server/utils/installStatus.js` and `server/utils/installerConfig.js` to strip administrator identity and absolute disk paths, and masked runtime configuration secrets.
- **Error Sanitization**: Updated `globalErrorHandler` in `server/middleware.js` to return generic client error messages and avoid leaking raw stack or exception messages.
- **Path Traversal (ZipSlip) Defense**: `resolveSafeUploadTarget` rejects archive entries containing `..` or absolute paths, preventing file overwrites outside the dedicated uploads folder.
- **Memory Denial of Service (DoS) Mitigation**: Replaced JSZip buffer loading in the installer route with disk-backed streaming decompression via `yauzl`, allowing multi-hundred-megabyte uploads without memory spikes.
- **Admin Account Verification**: Uploaded bundles are validated to ensure `users` table contains at least one administrator account (`role === 'admin'` or `id === 'admin-root'`) prior to replacing local database data.
- **Session Purging**: All existing sessions from the source instance are truncated during restoration to enforce re-authentication.

### Tests and Validation

- **Installer Integration Tests**:
  - [`pages/Install.test.tsx`](./pages/Install.test.tsx): Validated full installer flow, admin creation, and summary reporting.
  - [`App.install.test.tsx`](./App.install.test.tsx): Validated route protection and fallback states with `allowBackupMigration` flags.
- **Snapshot Tests**:
  - [`tests/installStatus.snapshot.test.ts`](./tests/installStatus.snapshot.test.ts): Verified capability schema and installer status payloads.

### Files Changed

- `vite.config.ts` — Scoped client environment variable defines.
- `server/routes/proxy.js` — Google AI server proxy route.
- `services/geminiService.ts` — Client calls migrated to server proxy.
- `services/googleDrive.ts` — Client-safe environment resolution.
- `server/middleware.js` — Generic error handler shielding.
- `index.js` — Static upload authentication protection.
- `server/utils/backupRestore.js` — Modular backup/restore engine and migration helpers.
- `server/routes/app.js` — Disk-backed migration upload endpoint, lock middleware, and cleanup handlers.
- `server/routes/admin.js` — Refactored to use shared `backupRestore.js` routines.
- `server/utils/installStatus.js` — Capability check and diagnostic path/identity redaction.
- `server/utils/installerConfig.js` — Masked runtime secrets.
- `pages/Install.tsx` — Migration card UI, file upload trigger, and migration report card.
- `services/api/app.ts` — Added `migrateFromFullBackup` method and type signatures.
- `types.ts` — Extended `InstallStatus` capabilities.
- `docs/environment.md` — Environment reference documentation.
- `docs/migration.md` — Migration guide and disaster recovery documentation.
- `README.md` — Cross-referenced migration documentation.
- `README.md` — Cross-referenced migration documentation.

---

## [0.16.100] - 2026-10-20 (Release Commit: [`9d999f0`](https://github.com/rontea/AIMANA-Asparagus/commit/9d999f0))

### Features and Functionality

- **Provider Registry Multi-Lane Renewal**: Added `renewProviderLanes` in `components/hub/IntelligenceHubContent.tsx` to execute sequential synchronization across all supported provider registries (`api.settings.syncGoogleModels()`, `/api/settings/registry/sync/pollinations-image`, `/api/settings/registry/sync/pollinations-text`, `/api/settings/registry/sync/pollinations-audio`, `/api/settings/registry/sync/pollinations-video`), report per-lane counts, and dispatch `aimana-registry-updated`.
- **Dynamic Model Catalog Reconciliation**: Implemented automated deletion of stale system models in Pollinations text, image, video, and audio registries (`DELETE FROM custom_engines WHERE provider = 'pollinations' AND category = ... AND isSystem = 1 AND id NOT IN (...)`) so removed upstream models do not persist as phantom engines.

### Code and Architecture

- **`components/hub/IntelligenceHubContent.tsx`**: Added state hooks (`isRenewingProviderLanes`, `providerRenewalSummary`, `renewalError`), aggregated renewal banner messaging, and a primary action trigger card. Synchronized disabled states across individual sync cards while multi-lane renewal is running.
- **`server/db/seed.js`**: Updated `seedCustomEngines()` to query existing `custom_engines` for official Pollinations models (`configJson LIKE '%source=official%'`) and filter out hardcoded default seed blueprints for categories that already possess live synced official models.
- **`server/routes/settings.js`**:
  - Added query parameter `?source=official` to `textSource`, `imageSource`, and `videoSource` metadata stored in `configJson`.
  - Added title fallback (`remote?.title || override.label || description`) across text, image, and video sync handlers.
  - Updated video catalog sync to query upstream `POLLINATIONS_VIDEO_MODELS_URL` instead of media models URL.
  - Added scoped pruning queries during sync to delete deprecated system engines not present in the latest provider catalog.
- **`components/AssetCard.tsx`**: Changed thumbnail image class from `object-cover` to `object-contain` to maintain complete aspect-ratio visibility without cropping previews.
- **`internal.docs/checkpoint-hub.md`**: Updated documentation detailing the sequential multi-lane renewal behavior and stale engine cleanup mechanics.
- **`internal.todo/`**: Added comprehensive architecture specifications for release pipelines (`plan_cicd.md`) and manual update systems (`todo-owner-application-update-system-2026-07-21.md`).

### Bug Fixes

- **Seed Blueprint Overwrites**: Fixed server startup / re-seeding overwriting dynamic Pollinations engine catalogs with static fallback blueprints.
- **Phantom System Engines**: Fixed removed or renamed upstream Pollinations models lingering permanently in `custom_engines` as orphaned system engines.
- **Video Catalog Upstream Endpoint**: Corrected video sync handler fetching from `POLLINATIONS_MEDIA_MODELS_URL` rather than the dedicated `POLLINATIONS_VIDEO_MODELS_URL`.

### Tests and Validation

- Executed server automated test suite via Node test runner (`node --test server/tests/**/*.test.mjs`): 109 tests passed, 0 failures, 0 skipped.
- Verified schema safety: stale model pruning explicitly targets `isSystem = 1` and excludes user-forged or custom engines (`isSystem = 0`).
- Validated TypeScript typing and build consistency on `IntelligenceHubContent.tsx` and related components.

### Known Issues and Limitations

- Provider lane renewal requires network connectivity to upstream Google and Pollinations APIs; individual failed lanes surface in summary banner without blocking succeeding lanes.

### Files Changed

- `components/hub/IntelligenceHubContent.tsx` — Added "Renew All Lanes" UI callout card, state management, and sequential sync execution.
- `internal.docs/checkpoint-hub.md` — Updated operational documentation for multi-lane registry renewal.
- `server/db/seed.js` — Guarded default Pollinations blueprints against overwriting official live models.
- `server/routes/settings.js` — Enhanced Pollinations sync handlers with source tracking, title fallback, correct endpoint routing, and stale engine pruning.
- `components/AssetCard.tsx` — Switched image display to `object-contain`.
- `README.md` — Added link to public `CHANGELOG.md`.
- `internal.todo/plan_cicd.md` — CI/CD architecture plan.
- `internal.todo/todo-owner-application-update-system-2026-07-21.md` — Owner update system plan.

### Notes

- User-forged custom models are preserved during registry reconciliation because queries explicitly condition on `isSystem = 1`.

---

## [0.16.99-dev] - 2026-06-27 (development snapshot)

### Features and Functionality

- **Multi-Modal Generation Architecture**: Initial integration of Text, Visual, Motion, and Audio generation pipelines bridging Google Gemini, Pollinations, and experimental NVIDIA NIM engines.
- **Pollinations BYOP (Bring Your Own Pollen)**: Installer-level and runtime credential provisioning enabling direct BYOP token usage for dedicated API quotas.
- **RAG-Assisted Prompt Assistant**: Retrieval-augmented prompt engineering engine utilizing local project vector embeddings, search citations, and session management.
- **Digital Asset Management (DAM) Core**: Offline SQLite persistence, collection galleries, bulk reference asset manipulation, and encrypted backup manifest engine covering conversations and RAG vectors.
- **First-Run Web Installer**: Initial zero-dependency web installer handling database bootstrapping, initial admin provisioning, and system environment verification.

### Code and Architecture

- **`server/db/`**: Schema initialization and migration engine using SQLite3.
- **`server/routes/`**: Foundation REST endpoints for assets, collections, intelligence models, authentication, and system backups.
- **`components/` & `pages/`**: React 18 single-page application structure utilizing Tailwind CSS and HashRouter.



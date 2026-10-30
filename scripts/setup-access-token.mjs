#!/usr/bin/env node

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const MIN_TOKEN_LENGTH = 32;
const rotate = process.argv.includes('--rotate');

const main = () => {
    const raw = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
    const environmentToken = String(process.env.INSTALL_SETUP_TOKEN || '').trim();
    const fileToken = String(dotenv.parse(raw).INSTALL_SETUP_TOKEN || '').trim();
    const current = environmentToken || fileToken;
    if (environmentToken && rotate) {
        throw new Error('INSTALL_SETUP_TOKEN is supplied by the process environment. Rotate it in the deployment environment, not from this command.');
    }
    if (current && current.length < MIN_TOKEN_LENGTH && !rotate) {
        throw new Error('INSTALL_SETUP_TOKEN is too short. Re-run with --rotate to replace it with a secure token.');
    }

    const token = current && !rotate ? current : crypto.randomBytes(32).toString('base64url');
    const lines = raw ? raw.split(/\r?\n/) : [];
    let replaced = false;
    const nextLines = lines.map((line) => {
        if (!/^\s*(?:export\s+)?INSTALL_SETUP_TOKEN\s*=/.test(line)) return line;
        if (replaced) return '';
        replaced = true;
        return `INSTALL_SETUP_TOKEN=${token}`;
    });
    if (!replaced) nextLines.push(`INSTALL_SETUP_TOKEN=${token}`);

    const nextRaw = `${nextLines.filter((line, index, all) => !(index === all.length - 1 && line === '')).join('\n').trimEnd()}\n`;
    fs.writeFileSync(ENV_PATH, nextRaw, { encoding: 'utf8', mode: 0o600 });
    try {
        if (process.platform !== 'win32') fs.chmodSync(ENV_PATH, 0o600);
    } catch {
        // Some filesystems do not support POSIX permission bits.
    }

    process.stdout.write(`${rotate ? 'Generated a new' : current ? 'Installer setup' : 'Generated installer setup'} token.\n`);
    process.stdout.write(`${token}\n`);
    process.stdout.write('Keep this token private. It is accepted only while first-run setup is open.\n');
};

try {
    main();
} catch (error) {
    process.stderr.write(`[setup:token] ${error?.message || 'Could not configure installer setup access.'}\n`);
    process.exitCode = 1;
}

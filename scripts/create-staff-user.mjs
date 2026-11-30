#!/usr/bin/env node
// Creates a staff account for the admin dashboard and grants it a role.
//
//   pnpm staff:create --email ops@example.com --role admin
//
// - Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env at the repo root,
//   and nowhere else. The key is never printed.
// - Asks for the password at a hidden prompt, twice. It is never a command-line
//   argument, so it cannot end up in terminal history.
// - Safe to re-run: an existing staff user is not recreated and keeps its
//   password; only a missing role is added.
// - Works on the local stack only, unless --allow-remote is passed and the
//   project ref is typed to confirm.
// - Writes an audit_log entry whenever it changes something.

import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { StaffUserError, run } from './lib/staff-user.mjs';

const ENV_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');

function requireTerminal() {
  if (!process.stdin.isTTY) {
    throw new StaffUserError('Run this in an interactive terminal: it needs to ask you questions.');
  }
}

/** @param {string} question */
async function askVisible(question) {
  requireTerminal();
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/**
 * Reads a line without echoing it. Handles backspace, and Ctrl+C cancels.
 *
 * @param {string} question
 * @returns {Promise<string>}
 */
function askHidden(question) {
  requireTerminal();
  const stdin = process.stdin;
  process.stderr.write(question);

  return new Promise((resolve, reject) => {
    let value = '';

    /** @param {string | Buffer} chunk */
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') {
          finish();
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          finish();
          process.stderr.write('\n');
          reject(new StaffUserError('Cancelled. Nothing was changed.'));
          return;
        }
        if (char === '\u007f' || char === '\b') {
          value = [...value].slice(0, -1).join('');
        } else if (char >= ' ') {
          value += char;
        }
      }
    };

    const finish = () => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };

    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

try {
  await run(process.argv.slice(2), ENV_PATH, {
    prompt: { visible: askVisible, hidden: askHidden },
    fetch: globalThis.fetch,
    log: (line) => console.log(line),
  });
} catch (error) {
  if (error instanceof StaffUserError) {
    console.error(error.message);
    process.exitCode = 1;
  } else {
    throw error;
  }
}

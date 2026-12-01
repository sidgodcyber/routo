// Core of scripts/create-staff-user.mjs, kept apart from the terminal so the
// tests can drive the whole flow with a stub prompt.
//
// Talks to Supabase only over its HTTP APIs (Auth admin API and PostgREST) with
// the service role key. The key is sent in request headers and never printed.

import { readFile } from 'node:fs/promises';
import { parseArgs as parseNodeArgs, parseEnv } from 'node:util';

/** Roles this script may grant. Passenger and driver come from the apps. */
export const STAFF_ROLES = /** @type {const} */ (['admin']);

/** Matches the staff password rule in supabase/config.toml. */
export const MIN_PASSWORD_LENGTH = 12;
/** Supabase Auth hashes with bcrypt, which ignores anything past 72 bytes. */
export const MAX_PASSWORD_BYTES = 72;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const HOSTED_PROJECT = /^([a-z0-9]{20})\.supabase\.co$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERS_PAGE_SIZE = 1000;
const SOURCE = 'scripts/create-staff-user.mjs';

export const USAGE = 'Usage: pnpm staff:create --email <email> --role admin [--allow-remote]';

/** A problem the person running the script can fix; printed without a stack trace. */
export class StaffUserError extends Error {
  /** @override */
  name = 'StaffUserError';
}

/**
 * @typedef {(typeof STAFF_ROLES)[number]} StaffRole
 * @typedef {{ email: string, role: StaffRole, allowRemote: boolean }} Options
 * @typedef {{ url: URL, serviceRoleKey: string }} Target
 * @typedef {{ visible(question: string): Promise<string>, hidden(question: string): Promise<string> }} Prompt
 * @typedef {{ prompt: Prompt, fetch: typeof globalThis.fetch, log: (line: string) => void }} Io
 * @typedef {{ userId: string, createdUser: boolean, addedRole: boolean }} Outcome
 */

/**
 * @param {string[]} argv
 * @returns {Options}
 */
export function parseOptions(argv) {
  if (argv.some((arg) => arg === '--password' || arg.startsWith('--password='))) {
    throw new StaffUserError(
      'Do not pass the password on the command line; it would be saved in your terminal history. ' +
        'The script asks for it at a hidden prompt.',
    );
  }

  let values;
  try {
    ({ values } = parseNodeArgs({
      args: argv,
      options: {
        email: { type: 'string' },
        role: { type: 'string' },
        'allow-remote': { type: 'boolean', default: false },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    throw new StaffUserError(`${/** @type {Error} */ (error).message}\n${USAGE}`);
  }

  const email = values.email?.trim().toLowerCase();
  if (!email) throw new StaffUserError(`--email is required.\n${USAGE}`);
  if (!EMAIL.test(email)) throw new StaffUserError(`"${email}" is not an email address.`);

  const role = values.role?.trim();
  if (!role) throw new StaffUserError(`--role is required.\n${USAGE}`);
  if (!isStaffRole(role)) {
    throw new StaffUserError(`--role must be one of: ${STAFF_ROLES.join(', ')}. Passengers and drivers sign up in the app.`);
  }

  return { email, role, allowRemote: values['allow-remote'] === true };
}

/**
 * @param {string} role
 * @returns {role is StaffRole}
 */
function isStaffRole(role) {
  return /** @type {readonly string[]} */ (STAFF_ROLES).includes(role);
}

/**
 * Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the given .env file,
 * and from nowhere else: not from the shell environment.
 *
 * @param {string} envPath
 * @returns {Promise<Target>}
 */
export async function readTarget(envPath) {
  let text;
  try {
    text = await readFile(envPath, 'utf8');
  } catch {
    throw new StaffUserError(`Cannot read ${envPath}. Copy .env.example to .env and fill in the Supabase values.`);
  }

  const env = parseEnv(text);
  const rawUrl = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl) throw new StaffUserError(`SUPABASE_URL is not set in ${envPath}.`);
  if (!serviceRoleKey) {
    throw new StaffUserError(
      `SUPABASE_SERVICE_ROLE_KEY is not set in ${envPath}. For the local stack, \`pnpm exec supabase status\` shows it.`,
    );
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new StaffUserError(`SUPABASE_URL in ${envPath} is not a valid URL.`);
  }
  return { url, serviceRoleKey };
}

/**
 * @param {URL} url
 * @returns {boolean}
 */
export function isLocal(url) {
  return LOCAL_HOSTS.has(url.hostname);
}

/**
 * What a person must type to confirm a remote target: the project ref for a
 * hosted project (<ref>.supabase.co), otherwise the full host name.
 *
 * @param {URL} url
 * @returns {string}
 */
export function confirmationFor(url) {
  return HOSTED_PROJECT.exec(url.hostname)?.[1] ?? url.hostname;
}

/**
 * Refuses anything but the local stack unless --allow-remote was passed and the
 * person types the project ref.
 *
 * @param {URL} url
 * @param {boolean} allowRemote
 * @param {Prompt} prompt
 */
export async function confirmTarget(url, allowRemote, prompt) {
  if (isLocal(url)) return;

  const expected = confirmationFor(url);
  if (!allowRemote) {
    throw new StaffUserError(
      `SUPABASE_URL points at ${url.hostname}, not the local stack. ` +
        'To create a staff user there, run again with --allow-remote.',
    );
  }

  const typed = (await prompt.visible(`This changes the REMOTE project ${url.hostname}. Type ${expected} to continue: `)).trim();
  if (typed !== expected) {
    throw new StaffUserError('That did not match. Nothing was changed.');
  }
}

/**
 * Asks twice at a hidden prompt and checks the length.
 *
 * @param {Prompt} prompt
 * @returns {Promise<string>}
 */
export async function askPassword(prompt) {
  const password = await prompt.hidden(`Password for the new user (at least ${MIN_PASSWORD_LENGTH} characters): `);
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new StaffUserError(`The password must be at least ${MIN_PASSWORD_LENGTH} characters. Nothing was changed.`);
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    throw new StaffUserError(`The password must be at most ${MAX_PASSWORD_BYTES} bytes. Nothing was changed.`);
  }
  const again = await prompt.hidden('Type it again: ');
  if (again !== password) {
    throw new StaffUserError('The passwords did not match. Nothing was changed.');
  }
  return password;
}

/**
 * Creates the staff user if missing, then grants the role if missing. Safe to
 * re-run: an existing user is never recreated and its password is not touched.
 * Writes one audit_log entry when something changed.
 *
 * @param {Target} target
 * @param {Options} options
 * @param {Io} io
 * @returns {Promise<Outcome>}
 */
export async function ensureStaffUser(target, options, io) {
  const api = supabaseApi(target, io.fetch);

  let user = await api.findUserByEmail(options.email);
  let createdUser = false;

  if (user === null) {
    const password = await askPassword(io.prompt);
    const created = await api.createStaffUser(options.email, password);
    // Someone else created it between our lookup and now: use theirs.
    user = created ?? (await api.findUserByEmail(options.email));
    if (user === null) throw new StaffUserError(`Supabase reported ${options.email} exists but it could not be found.`);
    createdUser = created !== null;
  } else if (user.app_metadata?.routo_staff !== true) {
    throw new StaffUserError(
      `${options.email} belongs to an account that was not created as staff. ` +
        'Staff accounts are separate from passenger and driver accounts; use another email address.',
    );
  }

  const addedRole = await api.grantRole(user.id, options.role);

  if (createdUser || addedRole) {
    try {
      await api.writeAudit({
        actor_id: null,
        action: createdUser ? 'staff.create' : 'role.grant',
        entity: 'user_roles',
        entity_id: user.id,
        before: null,
        // IDs and roles only: the log is append-only and can never be erased (D62).
        after: { role: options.role, created_user: createdUser, source: SOURCE },
      });
    } catch (error) {
      throw new StaffUserError(
        `The change was made, but writing the audit_log entry failed: ${/** @type {Error} */ (error).message}. ` +
          'Add the entry by hand.',
      );
    }
  }

  return { userId: user.id, createdUser, addedRole };
}

/**
 * @param {string[]} argv
 * @param {string} envPath
 * @param {Io} io
 * @returns {Promise<Outcome>}
 */
export async function run(argv, envPath, io) {
  const options = parseOptions(argv);
  const target = await readTarget(envPath);
  await confirmTarget(target.url, options.allowRemote, io.prompt);

  const outcome = await ensureStaffUser(target, options, io);

  const where = isLocal(target.url) ? 'the local stack' : target.url.hostname;
  if (outcome.createdUser) {
    io.log(`Created ${options.email} on ${where} and granted ${options.role}. User id: ${outcome.userId}`);
  } else if (outcome.addedRole) {
    io.log(`${options.email} already existed on ${where}; granted ${options.role}. User id: ${outcome.userId}`);
  } else {
    io.log(`${options.email} already has ${options.role} on ${where}. Nothing changed.`);
  }
  return outcome;
}

// ---------------------------------------------------------------------------
// Supabase HTTP calls
// ---------------------------------------------------------------------------

/**
 * @typedef {{ id: string, email?: string, app_metadata?: { routo_staff?: unknown } }} AuthUser
 */

/**
 * @param {Target} target
 * @param {typeof globalThis.fetch} fetch
 */
function supabaseApi(target, fetch) {
  const base = target.url.href.replace(/\/+$/, '');
  /** @type {Record<string, string>} */
  const headers = { apikey: target.serviceRoleKey, 'content-type': 'application/json' };
  // Legacy service role keys are JWTs and also go in Authorization. The newer
  // sb_secret_ keys are accepted in `apikey` only.
  if (target.serviceRoleKey.startsWith('eyJ')) headers.authorization = `Bearer ${target.serviceRoleKey}`;

  /**
   * @param {string} path
   * @param {RequestInit} [init]
   */
  async function call(path, init = {}) {
    let response;
    try {
      response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers } });
    } catch (error) {
      throw new StaffUserError(`Cannot reach ${target.url.host}: ${/** @type {Error} */ (error).message}`);
    }
    return response;
  }

  return {
    /**
     * @param {string} email
     * @returns {Promise<AuthUser | null>}
     */
    async findUserByEmail(email) {
      for (let page = 1; ; page += 1) {
        const response = await call(`/auth/v1/admin/users?page=${page}&per_page=${USERS_PAGE_SIZE}`);
        await expectOk(response, 'list users');
        const { users } = /** @type {{ users: AuthUser[] }} */ (await response.json());
        const match = users.find((u) => u.email?.toLowerCase() === email);
        if (match) return match;
        if (users.length < USERS_PAGE_SIZE) return null;
      }
    },

    /**
     * Returns null when the email is already taken.
     *
     * @param {string} email
     * @param {string} password
     * @returns {Promise<AuthUser | null>}
     */
    async createStaffUser(email, password) {
      const response = await call('/auth/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({ email, password, email_confirm: true, app_metadata: { routo_staff: true } }),
      });
      if (response.status === 422) {
        const body = await readError(response);
        if (/already|exists|registered/i.test(body)) return null;
        throw new StaffUserError(`Supabase refused to create the user: ${body}`);
      }
      await expectOk(response, 'create the user');
      return /** @type {AuthUser} */ (await response.json());
    },

    /**
     * Returns true when the role was added, false when the user already had it.
     *
     * @param {string} userId
     * @param {StaffRole} role
     * @returns {Promise<boolean>}
     */
    async grantRole(userId, role) {
      const response = await call('/rest/v1/user_roles?on_conflict=user_id,role', {
        method: 'POST',
        headers: { prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({ user_id: userId, role }),
      });
      await expectOk(response, `grant ${role}`);
      const rows = /** @type {unknown[]} */ (await response.json());
      return rows.length > 0;
    },

    /** @param {Record<string, unknown>} entry */
    async writeAudit(entry) {
      const response = await call('/rest/v1/audit_log', {
        method: 'POST',
        headers: { prefer: 'return=minimal' },
        body: JSON.stringify(entry),
      });
      await expectOk(response, 'write the audit entry');
    },
  };
}

/**
 * @param {Response} response
 * @param {string} what
 */
async function expectOk(response, what) {
  if (response.ok) return;
  const hint = response.status === 401 || response.status === 403 ? ' Check SUPABASE_SERVICE_ROLE_KEY in .env.' : '';
  throw new StaffUserError(`Could not ${what} (HTTP ${response.status}): ${await readError(response)}.${hint}`);
}

/**
 * The error text Supabase sent back. Auth and PostgREST never echo the key.
 *
 * @param {Response} response
 * @returns {Promise<string>}
 */
async function readError(response) {
  const text = await response.text();
  try {
    const body = JSON.parse(text);
    return String(body.msg ?? body.message ?? body.error_description ?? body.error ?? text);
  } catch {
    return text.slice(0, 300);
  }
}

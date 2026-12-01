import { type KycFileType, sniffKycFileType } from '@routo/shared';

/**
 * Whether a KYC file is really a photo or PDF, judged by its first bytes on
 * the server (D70). Storage checks only the type a file claims to be, so a
 * phone once stored the text "File not found" as a JPEG and it was approved.
 */
export type FileCheck = { readable: true; type: KycFileType } | { readable: false; reason: string };

export const UNREADABLE_NOTE = 'It cannot be approved. Reject it and ask the driver to upload it again.';

/** How many bytes are enough to recognise every accepted type. */
const SNIFF_BYTES = 16;

export function checkFileBytes(bytes: Uint8Array | null): FileCheck {
  if (bytes === null) return { readable: false, reason: 'This file is missing from storage.' };
  if (bytes.length === 0) return { readable: false, reason: 'This file is empty.' };
  const type = sniffKycFileType(bytes);
  return type === null ? { readable: false, reason: 'This file is not a readable photo or PDF.' } : { readable: true, type };
}

/**
 * Reads the first bytes of each file through its signed link and checks
 * them. Asks for a byte range, so a 10 MB photo costs 16 bytes.
 */
export async function checkFiles(
  urls: ReadonlyMap<string, string>,
  paths: readonly string[],
  fetchFn: typeof fetch = fetch,
): Promise<Map<string, FileCheck>> {
  const checks = await Promise.all(
    paths.map(async (path): Promise<[string, FileCheck]> => {
      const url = urls.get(path);
      if (url === undefined) return [path, checkFileBytes(null)];
      try {
        const response = await fetchFn(url, { headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` }, cache: 'no-store' });
        if (!response.ok) return [path, checkFileBytes(null)];
        const bytes = new Uint8Array(await response.arrayBuffer()).slice(0, SNIFF_BYTES);
        return [path, checkFileBytes(bytes)];
      } catch {
        // Storage did not answer: say so rather than guess. The reviewer can reload.
        return [path, { readable: false, reason: 'This file could not be checked just now. Reload the page.' }];
      }
    }),
  );
  return new Map(checks);
}

/** Thrown when an approval is attempted on a file that is not a real photo or PDF. */
export class UnreadableFileError extends Error {
  constructor(readonly check: Extract<FileCheck, { readable: false }>) {
    super(`${check.reason} ${UNREADABLE_NOTE}`);
    this.name = 'UnreadableFileError';
  }
}

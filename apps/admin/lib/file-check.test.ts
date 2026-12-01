import { describe, expect, it } from 'vitest';
import { UNREADABLE_NOTE, UnreadableFileError, checkFileBytes, checkFiles } from './file-check.ts';
import { reviewErrorMessage } from './kyc-review.ts';

const bytes = (...b: number[]) => new Uint8Array(b);
const text = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1);
const PDF = text('%PDF-1.7\n%âãÏÓ\n1 0 obj');

describe('checkFileBytes', () => {
  it('accepts real photos and PDFs', () => {
    expect(checkFileBytes(JPEG)).toEqual({ readable: true, type: 'image/jpeg' });
    expect(checkFileBytes(PDF)).toEqual({ readable: true, type: 'application/pdf' });
  });

  it('says plainly what is wrong with anything else', () => {
    expect(checkFileBytes(text('File not found'))).toEqual({ readable: false, reason: 'This file is not a readable photo or PDF.' });
    expect(checkFileBytes(new Uint8Array())).toEqual({ readable: false, reason: 'This file is empty.' });
    expect(checkFileBytes(null)).toEqual({ readable: false, reason: 'This file is missing from storage.' });
  });
});

describe('checkFiles', () => {
  /** A stand-in for Storage: answers each signed link with the bytes stored for it, honouring the byte range. */
  function storage(files: Record<string, Uint8Array | number>) {
    const asked: { url: string; range: string | null }[] = [];
    const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
      const key = String(url);
      asked.push({ url: key, range: new Headers(init?.headers).get('range') });
      const file = files[key];
      if (typeof file === 'number') return new Response(null, { status: file });
      if (file === undefined) throw new TypeError('fetch failed');
      return new Response(file.slice(0, 16), { status: 206 });
    }) as typeof fetch;
    return { fetchFn, asked };
  }

  it('reads only the first 16 bytes of each file and checks them', async () => {
    const { fetchFn, asked } = storage({ 'u/a': JPEG, 'u/b': text('File not found'), 'u/c': 400 });
    const urls = new Map([
      ['a.jpg', 'u/a'],
      ['b.jpg', 'u/b'],
      ['c.jpg', 'u/c'],
    ]);
    const checks = await checkFiles(urls, ['a.jpg', 'b.jpg', 'c.jpg', 'gone.jpg', 'down.jpg'], fetchFn);

    expect(Object.fromEntries(checks)).toEqual({
      'a.jpg': { readable: true, type: 'image/jpeg' },
      'b.jpg': { readable: false, reason: 'This file is not a readable photo or PDF.' },
      'c.jpg': { readable: false, reason: 'This file is missing from storage.' },
      'gone.jpg': { readable: false, reason: 'This file is missing from storage.' },
      'down.jpg': { readable: false, reason: 'This file is missing from storage.' },
    });
    expect(asked.every((a) => a.range === 'bytes=0-15')).toBe(true);
  });

  it('does not pass a file it could not check', async () => {
    const { fetchFn } = storage({});
    const checks = await checkFiles(new Map([['a.jpg', 'u/offline']]), ['a.jpg'], fetchFn);
    expect(checks.get('a.jpg')).toEqual({ readable: false, reason: 'This file could not be checked just now. Reload the page.' });
  });
});

describe('refusing to approve a damaged file', () => {
  it('tells the reviewer to reject it instead', () => {
    const error = new UnreadableFileError({ readable: false, reason: 'This file is not a readable photo or PDF.' });
    expect(reviewErrorMessage(error)).toBe(`This file is not a readable photo or PDF. ${UNREADABLE_NOTE}`);
  });
});

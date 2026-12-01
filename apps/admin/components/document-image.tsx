'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * A document photo that says so plainly when it cannot be shown, instead of
 * the browser's broken-image icon. "Try again" reloads the page, which also
 * makes fresh five-minute links. A file that still fails is damaged: the
 * reviewer rejects it and the driver uploads it again.
 */
export function DocumentImage({ url, alt }: { url: string; alt: string }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const image = useRef<HTMLImageElement>(null);

  // An image that failed before the page became interactive never fires onError: check it once.
  useEffect(() => {
    const img = image.current;
    if (img !== null && img.complete && img.naturalWidth === 0) setFailed(true);
  }, [url]);

  if (failed) {
    return (
      <div className="doc-picture file" role="alert">
        <p>
          <strong>Couldn&rsquo;t load this document.</strong>{' '}
          <button
            type="button"
            className="text-link link-button"
            onClick={() => {
              setFailed(false);
              router.refresh();
            }}
          >
            Try again
          </button>
          <br />
          If it still does not load, the file is damaged: reject it and ask the driver to upload it again.
        </p>
      </div>
    );
  }

  return (
    <a className="doc-picture" href={url} target="_blank" rel="noreferrer noopener" title="Open full size">
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not a static asset */}
      <img ref={image} src={url} alt={alt} onError={() => setFailed(true)} />
    </a>
  );
}

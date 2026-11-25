'use client';

import { useState } from 'react';

/** Compartir el producto: hoja nativa del dispositivo si existe; si no, copia el enlace. Más atajos a redes. */
export function ShareButtons({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        return; // el usuario canceló
      }
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  const open = (base: string) => {
    window.open(base + encodeURIComponent(window.location.href), '_blank', 'noopener,noreferrer');
  };
  const btn = 'inline-flex min-h-9 items-center rounded-button px-2 text-[14px] hover:bg-paper';

  return (
    <div className="flex flex-wrap items-center gap-1 text-iron" aria-label="Compartir">
      <button type="button" onClick={() => void share()} className={btn}>
        <svg
          viewBox="0 0 16 16"
          className="mr-1.5 size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          aria-hidden="true"
        >
          <path d="M8 10V2M5 5l3-3 3 3M3 8v5h10V8" />
        </svg>
        {copied ? 'Enlace copiado' : 'Compartir'}
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => open('https://wa.me/?text=')}
        aria-label="Compartir en WhatsApp"
      >
        WhatsApp
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => open('https://www.facebook.com/sharer/sharer.php?u=')}
        aria-label="Compartir en Facebook"
      >
        Facebook
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => open('https://twitter.com/intent/tweet?url=')}
        aria-label="Compartir en X"
      >
        X
      </button>
    </div>
  );
}

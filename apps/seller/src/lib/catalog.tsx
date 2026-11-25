import { describeAttributes, formatMinor } from '@marketplace/contracts';

/** Imagen de producto servida por la API (mismo origen vía rewrite). Alt obligatorio para accesibilidad. */
export function Thumb({
  mediaId,
  alt,
  size = 48,
}: {
  mediaId: string | null;
  alt: string;
  size?: number;
}) {
  if (!mediaId) {
    return (
      <span
        role="img"
        aria-label="Sin imagen"
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center rounded-input border border-dashed border-mist text-[11px] text-fog"
      >
        Sin foto
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/v1/seller/media/${mediaId}?size=${size > 160 ? 'medium' : 'thumb'}`}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      className="shrink-0 rounded-input border border-cloud object-cover"
      style={{ width: size, height: size }}
    />
  );
}

export const money = (minor: string) => formatMinor(minor);
export const attrs = (a: Record<string, string>) => describeAttributes(a);

export function flattenCategories(
  nodes: { id: string; name: string; children: unknown[] }[],
  depth = 0,
): { id: string; label: string }[] {
  return nodes.flatMap((n) => [
    { id: n.id, label: `${'— '.repeat(depth)}${n.name}` },
    ...flattenCategories(n.children as never, depth + 1),
  ]);
}

export function buildHref(
  path: string,
  params: Record<string, string | number | undefined | null>,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  return qs.size ? `${path}?${qs}` : path;
}

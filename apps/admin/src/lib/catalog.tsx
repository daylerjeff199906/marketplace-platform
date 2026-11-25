import { describeAttributes, formatMinor } from '@marketplace/contracts';

/** Imagen servida por la API de administración (mismo origen vía rewrite). */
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
      src={`/api/v1/admin/catalog/media/${mediaId}`}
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

/**
 * Logo de la tienda: la imagen que subió el comercio; si aún no tiene, un monograma con las iniciales (la tienda
 * oficial usa el acento, uso puntual; las demás, tinta).
 */
export function MerchantLogo({
  name,
  slug,
  logoSha256,
  official = false,
  size = 56,
}: {
  name: string;
  slug?: string;
  logoSha256?: string | null;
  official?: boolean;
  size?: number;
}) {
  if (slug && logoSha256) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/v1/merchants/${slug}/logo?v=${logoSha256.slice(0, 12)}`}
        alt={`Logo de ${name}`}
        width={size}
        height={size}
        loading="lazy"
        style={{ width: size, height: size }}
        className="shrink-0 rounded-input border border-cloud bg-snow object-cover"
      />
    );
  }
  const initials =
    name
      .replace(/\(.*?\)/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?';
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      className={`flex shrink-0 items-center justify-center rounded-input font-semibold tracking-tight ${official ? 'bg-lime text-obsidian' : 'bg-obsidian text-snow'}`}
    >
      {initials}
    </span>
  );
}

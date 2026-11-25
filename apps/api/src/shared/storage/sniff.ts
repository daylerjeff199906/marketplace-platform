/** Tipo REAL del archivo por su firma (magic bytes): PDF, JPEG o PNG. No se confía en el Content-Type del cliente. */
export function sniffDocument(
  buf: Buffer,
): { mime: 'application/pdf' | 'image/jpeg' | 'image/png'; ext: 'pdf' | 'jpg' | 'png' } | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-')
    return { mime: 'application/pdf', ext: 'pdf' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { mime: 'image/jpeg', ext: 'jpg' };
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return { mime: 'image/png', ext: 'png' };
  return null;
}

/** Nombre de archivo seguro para mostrar y para cabeceras. */
export const safeFilename = (name: string): string =>
  name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'archivo';

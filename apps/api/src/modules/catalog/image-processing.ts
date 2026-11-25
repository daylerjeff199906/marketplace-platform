import sharp from 'sharp';

export const IMAGE_LIMITS = {
  /** Lado máximo de la imagen guardada (se reduce, nunca se amplía). */
  fullMaxSide: 2000,
  mediumSide: 800,
  thumbSide: 320,
  /** Protección contra «bombas de descompresión»: una foto de 5 MB puede declarar miles de millones de píxeles. */
  maxInputPixels: 40_000_000,
} as const;

export type ImageKind = {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
};

export interface ProcessedImage {
  /** Imagen principal: mismo formato, orientada, ≤ 2000 px y SIN metadatos (EXIF/GPS, perfiles, comentarios). */
  full: {
    buffer: Buffer;
    mime: ImageKind['mime'];
    ext: ImageKind['ext'];
    width: number;
    height: number;
  };
  /** Derivados WebP para listados y paneles. */
  medium: Buffer;
  thumb: Buffer;
}

export class InvalidImageError extends Error {}

const open = (input: Buffer) =>
  // `.rotate()` aplica la orientación EXIF a los píxeles (si no, al borrar el EXIF la foto se vería girada).
  sharp(input, { limitInputPixels: IMAGE_LIMITS.maxInputPixels, failOn: 'error' }).rotate();

/**
 * Normaliza una imagen subida por un vendedor: decodifica de verdad (un archivo con firma válida pero cuerpo corrupto
 * falla aquí), corrige la orientación, reduce, elimina TODOS los metadatos (por defecto sharp no los copia a la salida)
 * y genera derivados. Lanza `InvalidImageError` si no se puede procesar.
 */
export async function processImage(input: Buffer, kind: ImageKind): Promise<ProcessedImage> {
  try {
    const base = open(input).resize({
      width: IMAGE_LIMITS.fullMaxSide,
      height: IMAGE_LIMITS.fullMaxSide,
      fit: 'inside',
      withoutEnlargement: true,
    });
    const encoded =
      kind.mime === 'image/jpeg'
        ? base.jpeg({ quality: 86, mozjpeg: true })
        : kind.mime === 'image/png'
          ? base.png({ compressionLevel: 9 })
          : base.webp({ quality: 86 });
    const { data, info } = await encoded.toBuffer({ resolveWithObject: true });

    const derive = (side: number) =>
      sharp(data, { limitInputPixels: IMAGE_LIMITS.maxInputPixels })
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    const [medium, thumb] = await Promise.all([
      derive(IMAGE_LIMITS.mediumSide),
      derive(IMAGE_LIMITS.thumbSide),
    ]);
    return {
      full: {
        buffer: data,
        mime: kind.mime,
        ext: kind.ext,
        width: info.width,
        height: info.height,
      },
      medium,
      thumb,
    };
  } catch (e) {
    throw new InvalidImageError(e instanceof Error ? e.message : 'imagen no válida');
  }
}

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { InvalidImageError, processImage } from './image-processing.js';

const JPEG = { mime: 'image/jpeg', ext: 'jpg' } as const;
const PNG = { mime: 'image/png', ext: 'png' } as const;
const WEBP = { mime: 'image/webp', ext: 'webp' } as const;

const solid = (w: number, h: number, channels: 3 | 4 = 3) =>
  sharp({
    create: { width: w, height: h, channels, background: { r: 200, g: 40, b: 40, alpha: 1 } },
  });

describe('processImage', () => {
  it('reduce a 2000 px, genera miniaturas WebP y NO amplía imágenes pequeñas', async () => {
    const big = await solid(3000, 1500).jpeg().toBuffer();
    const out = await processImage(big, JPEG);
    expect(out.full).toMatchObject({ mime: 'image/jpeg', ext: 'jpg', width: 2000, height: 1000 });
    const medium = await sharp(out.medium).metadata();
    const thumb = await sharp(out.thumb).metadata();
    expect([medium.format, medium.width, medium.height]).toEqual(['webp', 800, 400]);
    expect([thumb.format, thumb.width, thumb.height]).toEqual(['webp', 320, 160]);

    const small = await solid(120, 90).png().toBuffer();
    const o2 = await processImage(small, PNG);
    expect(o2.full).toMatchObject({ mime: 'image/png', width: 120, height: 90 });
    expect((await sharp(o2.thumb).metadata()).width).toBe(120);
  });

  it('elimina los metadatos (EXIF, incluida la descripción/ubicación) y aplica la orientación a los píxeles', async () => {
    const withExif = await solid(300, 200)
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: { IFD0: { ImageDescription: 'Casa de Rosa, Av. Secreta 123' } },
      })
      .toBuffer();
    expect((await sharp(withExif).metadata()).orientation).toBe(6);
    // Con EXIF de entrada: la descripción existe en el original…
    const before = await sharp(withExif).metadata();
    expect(before.exif).toBeDefined();
    expect(before.exif!.toString('latin1')).toContain('Av. Secreta 123');
    // …y desaparece de la salida (principal y derivados). La orientación 6 gira 300×200 → 200×300.
    const out = await processImage(withExif, JPEG);
    expect(out.full).toMatchObject({ width: 200, height: 300 });
    for (const buf of [out.full.buffer, out.medium, out.thumb]) {
      const m = await sharp(buf).metadata();
      expect(m.exif).toBeUndefined();
      expect(m.icc).toBeUndefined();
      expect(buf.toString('latin1')).not.toContain('Av. Secreta');
    }
  });

  it('conserva el formato y la transparencia (PNG) y soporta WebP', async () => {
    const png = await sharp({
      create: { width: 50, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.4 } },
    })
      .png()
      .toBuffer();
    const o = await processImage(png, PNG);
    expect((await sharp(o.full.buffer).metadata()).hasAlpha).toBe(true);
    const webp = await solid(64, 64).webp().toBuffer();
    expect((await processImage(webp, WEBP)).full.mime).toBe('image/webp');
  });

  it('rechaza un archivo con firma válida pero contenido dañado', async () => {
    const good = await solid(200, 200).jpeg().toBuffer();
    const corrupt = Buffer.concat([good.subarray(0, 40), Buffer.alloc(300, 7)]);
    await expect(processImage(corrupt, JPEG)).rejects.toBeInstanceOf(InvalidImageError);
    await expect(
      processImage(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]), JPEG),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('rechaza «bombas de descompresión»: pocos KB que declaran más de 40 millones de píxeles', async () => {
    const bomb = await solid(7000, 7000).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024);
    await expect(processImage(bomb, PNG)).rejects.toBeInstanceOf(InvalidImageError);
  }, 60_000);
});

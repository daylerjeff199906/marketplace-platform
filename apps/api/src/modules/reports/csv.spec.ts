import { describe, expect, it } from 'vitest';
import { csvCell, decimalToMinor, minorToDecimal, parseCsv, toCsv } from './csv.js';

describe('csv: escritura', () => {
  it('lleva BOM, separador ; y CRLF, y entrecomilla lo necesario', () => {
    const out = toCsv(
      ['a', 'b'],
      [
        ['x;y', 'dice "hola"'],
        [1, 2n],
      ],
    );
    expect(out).toBe('﻿a;b\r\n"x;y";"dice ""hola"""\r\n1;2\r\n');
  });
  it('neutraliza fórmulas en texto pero no altera números', () => {
    for (const evil of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx', '\rx']) {
      expect(csvCell(evil).startsWith("'") || csvCell(evil).startsWith('"\'')).toBe(true);
    }
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
  });
});

describe('csv: importes', () => {
  it('convierte sin usar float', () => {
    expect(minorToDecimal(1990n)).toBe('19.90');
    expect(minorToDecimal(5n)).toBe('0.05');
    expect(minorToDecimal(-250n)).toBe('-2.50');
    expect(decimalToMinor('19.90')).toBe(1990n);
    expect(decimalToMinor('19,9')).toBe(1990n);
    expect(decimalToMinor('20')).toBe(2000n);
    expect(decimalToMinor('0.01')).toBe(1n);
  });
  it('rechaza importes no válidos', () => {
    for (const bad of ['', 'abc', '0', '0.00', '-1', '1.234', '12345678', '1e3', '1,2,3']) {
      expect(decimalToMinor(bad)).toBeNull();
    }
  });
});

describe('csv: lectura', () => {
  it('detecta el separador y quita el BOM', () => {
    expect(parseCsv('﻿sku;precio\r\nA;1')).toEqual([
      ['sku', 'precio'],
      ['A', '1'],
    ]);
    expect(parseCsv('sku,precio\nA,1')).toEqual([
      ['sku', 'precio'],
      ['A', '1'],
    ]);
    expect(parseCsv('sku\tprecio\nA\t1')[1]).toEqual(['A', '1']);
  });
  it('respeta comillas, comillas dobles y saltos de línea internos; ignora filas vacías', () => {
    expect(parseCsv('a;b\n"x;1";"di ""sí"""\n\n"l1\nl2";z\n')).toEqual([
      ['a', 'b'],
      ['x;1', 'di "sí"'],
      ['l1\nl2', 'z'],
    ]);
  });
  it('ida y vuelta con lo que escribe toCsv', () => {
    const rows = [
      ['=x', 'a;b'],
      ['"q"', 'línea\nnueva'],
    ];
    const back = parseCsv(toCsv(['c1', 'c2'], rows));
    expect(back[0]).toEqual(['c1', 'c2']);
    expect(back[2]).toEqual(['"q"', 'línea\nnueva']);
  });
});

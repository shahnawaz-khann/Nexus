import { describe, expect, it } from 'vitest';
import { sanitizeCsvCell } from './reportService.js';

describe('sanitizeCsvCell (CSV Formula Injection Protection)', () => {
  it('neutralizes leading formula trigger characters', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');
    expect(sanitizeCsvCell('\tcmd')).toBe("'\tcmd");
  });

  it('quotes cells containing commas or quotes safely', () => {
    expect(sanitizeCsvCell('Fix "auth", urgent')).toBe('"Fix ""auth"", urgent"');
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
  });
});

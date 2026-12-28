import { describe, expect, it } from 'vitest';
import { parsePageJump, stepZoom, ZOOM_STEPS, zoomLabel } from '@/lib/send/viewer-tools';

describe('send viewer tools', () => {
  it('steps the zoom through the fixed levels and stops at the ends', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.5, -1)).toBe(0.5);
    // Un valor entre niveles va al siguiente en esa dirección.
    expect(stepZoom(1.1, 1)).toBe(1.25);
    expect(stepZoom(1.1, -1)).toBe(1);
    let z = ZOOM_STEPS[0] as number;
    for (let i = 0; i < 10; i++) z = stepZoom(z, 1);
    expect(z).toBe(2);
  });

  it('formats the zoom as a percentage in each locale', () => {
    expect(zoomLabel(1.25, 'en')).toBe('125%');
    expect(zoomLabel(0.5, 'es')).toMatch(/^50\s?%$/);
    expect(zoomLabel(2, 'pt')).toMatch(/^200\s?%$/);
  });

  it('turns what was typed into a page, clamped to the document', () => {
    expect(parsePageJump('4', 6)).toBe(4);
    expect(parsePageJump(' 2 ', 6)).toBe(2);
    expect(parsePageJump('99', 6)).toBe(6);
    expect(parsePageJump('0', 6)).toBe(1);
    expect(parsePageJump('', 6)).toBeNull();
    expect(parsePageJump('3a', 6)).toBeNull();
    expect(parsePageJump('-1', 6)).toBeNull();
    expect(parsePageJump('1', 0)).toBeNull();
  });
});

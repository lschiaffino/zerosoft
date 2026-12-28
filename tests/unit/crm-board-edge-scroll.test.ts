import { describe, expect, it } from 'vitest';
import { EDGE_MAX_SPEED, EDGE_ZONE, edgeSpeed } from '@/components/crm/boardEdgeScroll';

describe('edgeSpeed (auto-scroll del board de deals al arrastrar)', () => {
  it('nothing in the middle of the board', () => {
    expect(edgeSpeed(600, 200, 1280)).toBe(0);
    expect(edgeSpeed(200 + EDGE_ZONE, 200, 1280)).toBe(0);
    expect(edgeSpeed(1280 - EDGE_ZONE, 200, 1280)).toBe(0);
  });

  it('scrolls toward the edge the pointer is near, faster the closer it gets', () => {
    expect(edgeSpeed(1279, 200, 1280)).toBeGreaterThan(0);
    expect(edgeSpeed(201, 200, 1280)).toBeLessThan(0);
    expect(edgeSpeed(1280 - 5, 200, 1280)).toBeGreaterThan(edgeSpeed(1280 - 40, 200, 1280));
  });

  it('keeps the top speed past the edge (the pointer outside the board)', () => {
    expect(edgeSpeed(1400, 200, 1280)).toBe(EDGE_MAX_SPEED);
    expect(edgeSpeed(0, 200, 1280)).toBe(-EDGE_MAX_SPEED);
  });

  it('does nothing in a strip too narrow to drop anywhere', () => {
    expect(edgeSpeed(10, 0, EDGE_ZONE * 2 - 1)).toBe(0);
  });
});

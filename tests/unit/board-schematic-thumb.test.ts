import { describe, expect, it } from 'vitest';
import { cleanThumbnail, createBoard, getBoard, listBoards } from '@/lib/boards';
import { BOARD_TEMPLATES, buildTemplateScene, schematicThumbnail } from '@/lib/board-templates';
import { SCHEMATIC_THUMB_MARK, type BoardScene } from '@/lib/boards-types';
import { makeUser } from './helpers';

const t = (k: string) => k;
const scene = (elements: unknown[]): BoardScene => ({ elements: elements as BoardScene['elements'], appState: {}, files: {} });

describe('board: miniatura esquemática del servidor', () => {
  it('cada plantilla da un SVG que pasa el filtro de miniaturas y lleva la marca', () => {
    for (const key of BOARD_TEMPLATES) {
      const svg = schematicThumbnail(buildTemplateScene(key, t));
      expect(svg, key).not.toBeNull();
      expect(cleanThumbnail(svg), key).toBe(svg);
      expect(svg).toContain(SCHEMATIC_THUMB_MARK);
    }
  });

  it('sin formas no hay miniatura', () => {
    expect(schematicThumbnail(scene([]))).toBeNull();
    expect(schematicThumbnail(scene([{ type: 'rectangle', x: 0, y: 0, width: 10, height: 10, isDeleted: true }]))).toBeNull();
  });

  it('salta elementos con números inválidos y no copia un color que no sea un color', () => {
    const svg = schematicThumbnail(
      scene([
        { type: 'rectangle', x: 0, y: 0, width: 40, height: 20, backgroundColor: '"/><script>x</script>' },
        { type: 'ellipse', x: 'a', y: 0, width: 10, height: 10 },
        { type: 'arrow', x: 0, y: 0, width: 10, height: 10, points: [[0, 0], ['x', 1]] },
        { type: 'diamond', x: 50, y: 0, width: 20, height: 20, backgroundColor: '#ffc9c9' },
      ]),
    )!;
    expect(svg).not.toContain('script');
    expect(svg).not.toContain('<ellipse');
    expect(svg).not.toContain('<polyline');
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('fill="#ffc9c9"');
    expect(svg).not.toContain('NaN');
  });

  it('una pizarra creada desde una plantilla sale con miniatura en la lista', async () => {
    const u = await makeUser('bschem');
    const b = await createBoard(u.id, u.id, 'Retro', { scene: buildTemplateScene('retro', t) });
    expect((await getBoard(u.id, b.id))?.thumbnail).toContain(SCHEMATIC_THUMB_MARK);
    expect((await listBoards(u.id)).find((x) => x.id === b.id)?.thumbnail).toContain(SCHEMATIC_THUMB_MARK);
  });

  it('la miniatura del cliente gana, y una pizarra vacía sigue sin miniatura', async () => {
    const u = await makeUser('bschem2');
    const own = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
    const withThumb = await createBoard(u.id, u.id, 'A', { scene: buildTemplateScene('kanban', t), thumbnail: own });
    expect((await getBoard(u.id, withThumb.id))?.thumbnail).toBe(own);
    const empty = await createBoard(u.id, u.id, 'B');
    expect((await getBoard(u.id, empty.id))?.thumbnail).toBeNull();
  });
});

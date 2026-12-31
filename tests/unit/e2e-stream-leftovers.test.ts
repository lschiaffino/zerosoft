// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { watchStreamLeftovers } from '../e2e/helpers/stream-leftovers';

type Streamed = Window & { $RB?: Node[]; __zsStreamLeftovers?: boolean };
const tick = () => new Promise((r) => setTimeout(r, 0));

/** El documento a mitad del streaming: esqueleto con su template y el segmento oculto encolado en $RB. */
function streaming() {
  document.body.innerHTML = '<main><!--$?--><template id="B:0"></template><div class="skeleton"></div><!--/$--></main><div hidden id="S:0"><article data-testid="wa-message">hola</article></div>';
  const w = window as Streamed;
  w.$RB = [document.getElementById('B:0')!, document.getElementById('S:0')!];
  return w;
}

describe('watchStreamLeftovers', () => {
  afterEach(() => {
    const w = window as Streamed;
    delete w.$RB;
    document.body.innerHTML = '';
  });

  it('saca el segmento oculto cuando React arma el boundary en el cliente y quita el template', async () => {
    const w = streaming();
    watchStreamLeftovers(w);
    // El cliente reemplaza el esqueleto (con el template) por su propia copia.
    document.querySelector('main')!.innerHTML = '<article data-testid="wa-message">hola</article>';
    await tick();
    expect(document.getElementById('S:0')).toBeNull();
    expect(document.querySelectorAll('[data-testid="wa-message"]')).toHaveLength(1);
  });

  it('deja el segmento mientras su template sigue en su lugar (lo revela $RV)', async () => {
    const w = streaming();
    watchStreamLeftovers(w);
    document.body.appendChild(document.createElement('span'));
    await tick();
    expect(document.getElementById('S:0')).not.toBeNull();
  });

  it('sin $RB no toca nada, y se instala una sola vez', async () => {
    document.body.innerHTML = '<div hidden id="S:1"><p>x</p></div>';
    const w = window as Streamed;
    watchStreamLeftovers(w);
    watchStreamLeftovers(w);
    document.body.appendChild(document.createElement('span'));
    await tick();
    expect(document.getElementById('S:1')).not.toBeNull();
    expect(w.__zsStreamLeftovers).toBe(true);
  });
});

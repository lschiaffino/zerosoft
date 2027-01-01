/**
 * Benchmark de la limpieza de dictados (Voice): cuánto tarda cada camino sobre
 * transcripciones de ejemplo, cortas y largas.
 *
 *   npx tsx scripts/voice-cleanup-bench.ts            # reglas, tamaño del prompt y tope del modo rápido
 *   AI_GATEWAY_API_KEY=… npx tsx scripts/voice-cleanup-bench.ts --ai [--runs 3] [--model anthropic/claude-haiku-4.5]
 *
 * Con --ai llama al modelo de la limpieza por el AI Gateway (mismo prompt que
 * producción) y mide el tiempo de cada pedido. Sin clave, mide solo lo local.
 * Para comparar con la transcripción en producción: `vercel logs -q "voice dictate timing"`
 * (la ruta del dictado escribe una línea con transcribeMs y cleanupMs, sin texto).
 */
import { performance } from 'node:perf_hooks';
import { generateText, gateway } from 'ai';
import { ruleCleanup } from '../lib/voice-cleanup';
import { cleanupInstructions, cleanupModelId, fastCleanupTimeoutMs, canSkipAiCleanup } from '../lib/voice-ai';

const SAMPLES: Array<{ name: string; text: string }> = [
  { name: 'corto es', text: 'eh mandame el deck antes del almuerzo' },
  { name: 'medio es', text: 'bueno este le escribo a juan para decirle que la reunión es el lunes no mejor el martes a las diez y que traiga el contrato firmado coma la factura y el resumen de ventas del mes pasado' },
  {
    name: 'largo es',
    text: 'hola juan cómo estás te escribo por lo del lanzamiento la idea es salir el martes pero antes necesitamos tres cosas primero la landing terminada segundo el mail para la base y tercero la demo grabada eh también quería decirte que el presupuesto de anuncios lo subimos a dos mil dólares y que ana se va a encargar de las redes la semana que viene tipo lo charlamos el jueves en la reunión de siempre si te parece bien avisame y lo cerramos saludos lautaro',
  },
  { name: 'medio en', text: 'um so the launch is on monday, no, I mean tuesday and we need three things first the landing second the email and third the demo' },
];

const args = process.argv.slice(2);
const useAi = args.includes('--ai');
const runs = Number(args[args.indexOf('--runs') + 1]) || 3;
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : cleanupModelId();

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function main() {
  console.log(`modelo de la limpieza: ${model}${useAi ? '' : ' (sin --ai: no se llama)'}`);
  for (const { name, text } of SAMPLES) {
    const words = text.split(/\s+/).length;
    const t = performance.now();
    let ruled = '';
    for (let i = 0; i < 200; i++) ruled = ruleCleanup(text, [], { context: 'chat' });
    const rulesMs = (performance.now() - t) / 200;
    const prompt = cleanupInstructions({ context: 'chat', tone: 'casual', words: [] });
    const row: Record<string, string | number> = {
      muestra: name,
      palabras: words,
      reglasMs: Number(rulesMs.toFixed(3)),
      promptChars: prompt.length,
      promptTokensAprox: Math.round(prompt.length / 4),
      sinIa: canSkipAiCleanup(text, 'casual', ruled) ? 'sí' : 'no',
      topeRapidoMs: fastCleanupTimeoutMs(text),
    };
    if (useAi) {
      const times: number[] = [];
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        await generateText({ model: gateway(model), instructions: prompt, prompt: text, temperature: 0, maxOutputTokens: Math.min(4000, 64 + text.length), maxRetries: 0 });
        times.push(performance.now() - t0);
      }
      row.iaMedianaMs = Math.round(median(times));
      row.iaMaxMs = Math.round(Math.max(...times));
    }
    console.log(JSON.stringify(row));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

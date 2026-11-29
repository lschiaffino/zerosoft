// Lo que corre en public/sandbox/mermaid-excalidraw.html: el conversor de Excalidraw, armado por
// scripts/sandbox/build-mermaid-to-excalidraw.mjs con Mermaid tomado del que ya cargó la página (mermaid.min.js).
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw';

globalThis.zsMermaidToExcalidraw = parseMermaidToExcalidraw;

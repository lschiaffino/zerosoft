'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface SpeechPart {
  key: string;
  text: string;
}

/**
 * Leer los updates en voz alta con la voz del navegador (speechSynthesis):
 * uno detrás del otro, para marcar cuál se está leyendo. `speaking` es la
 * clave del que suena (null si nada). Cada lectura nueva o `stop` invalida
 * la anterior: los eventos de una lectura cancelada no tocan el estado.
 */
export function usePulseSpeech(locale: string) {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const run = useRef(0);

  // Recién en el cliente: el servidor no sabe si el navegador tiene voz.
  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function');
  }, []);

  const stop = useCallback(() => {
    run.current += 1;
    setSpeaking(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const start = useCallback(
    (parts: SpeechPart[]) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const synth = window.speechSynthesis;
      const mine = ++run.current;
      synth.cancel();
      const list = parts.filter((p) => p.text.trim());
      const at = (i: number) => {
        if (mine !== run.current) return;
        if (i >= list.length) {
          setSpeaking(null);
          return;
        }
        const u = new window.SpeechSynthesisUtterance(list[i].text);
        u.lang = locale;
        u.onend = () => at(i + 1);
        u.onerror = () => {
          if (mine === run.current) setSpeaking(null);
        };
        setSpeaking(list[i].key);
        synth.speak(u);
      };
      at(0);
    },
    [locale],
  );

  // Al irse de la página, que no siga hablando.
  useEffect(
    () => () => {
      run.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    },
    [],
  );

  return { supported, speaking, start, stop };
}

'use client';

import { useState } from 'react';
import { Copy as CopyIcon, Check } from 'lucide-react';

export default function Copy({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  }
  return (
    <button type="button" className="copy" onClick={copy}>
      {done ? <Check size={14} /> : <CopyIcon size={14} />}
      {done ? 'Скопировано' : label || 'Копировать'}
    </button>
  );
}
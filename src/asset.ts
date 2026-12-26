/** Fetch a binary file. The claude.ai version cannot serve every file type, so there they travel as base64 in JSON (tools/pack_claude.mjs). */
const packed = !!document.querySelector('meta[name="roomfire-pack"]');
export async function asset(path: string, onBytes?: (got: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(packed ? path + '.json' : path); if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const parts: Uint8Array[] = []; let got = 0; const rd = r.body!.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onBytes?.(packed ? got * .75 : got); }
  const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  if (!packed) return all.buffer;
  const text = atob((JSON.parse(new TextDecoder().decode(all)) as string[]).join('')), out = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i); return out.buffer;
}
export const wasmPacked = packed;

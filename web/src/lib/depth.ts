/** Sunucunun kabul ettiği derinlik değerleri (internal/server/council.go ile aynı olmalı). */
export const DEPTHS = ['normal', 'derin'] as const
export type Depth = (typeof DEPTHS)[number]

/** Konsey isteğine eklenecek derinlik alanı. Soru oturumlarında ve normal derinlikte alan gönderilmez. */
export function depthField(kind: string, deep: boolean): { depth?: Depth } {
  return kind !== 'ask' && deep ? { depth: 'derin' } : {}
}

import { ShieldCheck, ShieldOff } from 'lucide-react'
import { cn } from '@/lib/cn'

/**
 * Sağlayıcıya giden metnin maskelenip maskelenmeyeceğini seçen düğme. Varsayılan kapalıdır (metin
 * olduğu gibi gider); açıkken adlar, @hesaplar, telefon, e-posta, kart, IBAN, TCKN, IP ve konumlar
 * etiketli yer tutuculara ([AD-1], [TEL-1]…) çevrilir. Durum her zaman yazıyla da gösterilir.
 */
export function MaskToggle({ on, onChange, compact }: { on: boolean; onChange: (v: boolean) => void; compact?: boolean }) {
  const Icon = on ? ShieldCheck : ShieldOff
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Kişisel bilgileri maskele"
      onClick={() => onChange(!on)}
      className={cn(
        'flex items-start gap-2.5 rounded-xl border text-left transition',
        compact ? 'px-2.5 py-1.5 text-[12.5px]' : 'w-full p-3 text-[13px]',
        on ? 'border-accent bg-accent/10' : 'border-line bg-raised hover:border-accent/50',
      )}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', on ? 'text-accent' : 'text-muted')} />
      <span>
        <b>Maskeleme: {on ? 'Açık' : 'Kapalı'}</b>
        {!compact && (
          <span className="block text-muted">
            {on
              ? 'Adlar, @hesaplar, telefon, e-posta, kart, IBAN, TCKN, IP ve konum etiketlenerek ([AD-1], [TEL-1]…) gönderilir. Sonuçlar sende gerçek adlarla görünür.'
              : 'Metin olduğu gibi gönderilir. Kişisel bilgileri gizlemek için bas.'}
          </span>
        )}
      </span>
    </button>
  )
}

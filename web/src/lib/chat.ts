export const commands = [
  'ozet',
  'istatistik',
  'konsey',
  'kanit',
  'karsilastir',
  'timeline',
  'harcama',
  'hafiza',
  'gizli',
  'kisiler',
  'kaynaklar',
  'yardim',
]
export const modes = ['Normal', 'Psikolojik yorum', 'İlişki analizi', 'Veri analisti', 'Kanıt', 'Konsey', 'Yerel']
export function localWidget(text: string, local: boolean) {
  const t = text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i').trim()
  const key = t.replace(/^\//, '')
  if (['ozet', 'istatistik', 'konsey', 'kanit', 'karsilastir', 'timeline'].includes(key)) return key
  if (local) {
    if (/konsey|rapor/.test(t)) return 'konsey'
    if (/kanit|kaynak mesaj/.test(t)) return 'kanit'
    if (/karsilastir|degisti|donem/.test(t)) return 'karsilastir'
    if (/zaman|gecmis/.test(t)) return 'timeline'
    if (/istatistik|kim daha|mesaj|iletisim|yanit|hafta|grafik|yaziyor/.test(t)) return 'istatistik'
    if (/ozet/.test(t)) return 'ozet'
  }
  return ''
}
export function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

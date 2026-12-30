import { expect, test } from 'vitest'
import { localWidget } from './chat'
test('yerel sorular ve açık komutlar', () => {
  expect(localWidget('Kim daha çok yazıyor?', true)).toBe('istatistik')
  expect(localWidget('/karşılaştır', false)).toBe('karsilastir')
  expect(localWidget('Konsey raporumu yorumla', false)).toBe('')
  expect(localWidget('Kanıt', true)).toBe('kanit')
})

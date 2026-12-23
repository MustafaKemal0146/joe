import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MaskToggle } from './MaskToggle'

describe('MaskToggle', () => {
  it('kapalıyken durumu açıkça "Kapalı" gösterir ve anahtar kapalıdır', () => {
    const html = renderToStaticMarkup(<MaskToggle on={false} onChange={() => {}} />)
    expect(html).toContain('Maskeleme: Kapalı')
    expect(html).toContain('aria-checked="false"')
    expect(html).toContain('olduğu gibi gönderilir')
  })
  it('açıkken "Açık" ve etiket örneğini gösterir', () => {
    const html = renderToStaticMarkup(<MaskToggle on onChange={() => {}} />)
    expect(html).toContain('Maskeleme: Açık')
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('[AD-1]')
  })
  it('kısa biçimde açıklama metni olmadan yalnızca durumu gösterir', () => {
    const html = renderToStaticMarkup(<MaskToggle compact on={false} onChange={() => {}} />)
    expect(html).toContain('Maskeleme: Kapalı')
    expect(html).not.toContain('olduğu gibi gönderilir')
  })
})

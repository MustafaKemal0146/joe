import { describe, expect, it } from 'vitest'
import { DEPTHS, depthField } from './depth'

describe('depthField', () => {
  it('derin analizde sunucunun kabul ettiği "derin" değerini gönderir', () => {
    expect(depthField('single', true)).toEqual({ depth: 'derin' })
    expect(depthField('pair', true)).toEqual({ depth: 'derin' })
    expect(DEPTHS).toContain(depthField('single', true).depth)
  })
  it('kapalıyken ya da soru oturumunda alan göndermez', () => {
    expect(depthField('single', false)).toEqual({})
    expect(depthField('ask', true)).toEqual({})
  })
})

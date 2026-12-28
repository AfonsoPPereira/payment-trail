import { expect, test } from 'vitest'
import { parseEuros } from '../src/format.ts'

test.each([
  ['12.5', 1250],
  ['0,07', 7],
  [' 1000 ', 100_000],
  ['1.005', undefined],
  ['-1', undefined],
  ['1e3', undefined],
  ['', undefined],
])('%s is %s cents', (text, cents) => expect(parseEuros(text)).toBe(cents))

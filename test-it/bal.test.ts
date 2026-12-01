import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanValue,
  normalizeCertification,
  normalizeCommuneCode,
  normalizeDate
} from '../lib/bal.ts'

test('normalizeCommuneCode pads numeric codes and preserves Corsica', () => {
  assert.equal(normalizeCommuneCode('1001'), '01001')
  assert.equal(normalizeCommuneCode('01001'), '01001')
  assert.equal(normalizeCommuneCode(22278), '22278')
  assert.equal(normalizeCommuneCode('22278.0'), '22278')
  assert.equal(normalizeCommuneCode('2A4'), '2A004')
  assert.equal(normalizeCommuneCode('2a004'), '2A004')
  assert.equal(normalizeCommuneCode(''), '')
})

test('normalizeDate keeps the date part of an ISO timestamp', () => {
  assert.equal(normalizeDate('2026-05-04T12:00:00.000Z', '2026-01-01'), '2026-05-04')
  assert.equal(normalizeDate('2026-05-04', '2026-01-01'), '2026-05-04')
  assert.equal(normalizeDate('04/05/2026', '2026-01-01'), '2026-05-04')
  assert.equal(normalizeDate('', '2026-01-01'), '2026-01-01')
  assert.equal(normalizeDate(null, '2026-01-01'), '2026-01-01')
})

test('normalizeCertification writes the BAL boolean as 1 or 0', () => {
  assert.equal(normalizeCertification(true), '1')
  assert.equal(normalizeCertification('1'), '1')
  assert.equal(normalizeCertification('true'), '1')
  assert.equal(normalizeCertification(false), '0')
  assert.equal(normalizeCertification('0'), '0')
  assert.equal(normalizeCertification(''), '0')
  assert.equal(normalizeCertification(null), '0')
})

test('cleanValue trims strings and removes NUL characters', () => {
  assert.equal(cleanValue('  Rue A \0 '), 'Rue A')
  assert.equal(cleanValue(29), '29')
  assert.equal(cleanValue(null), '')
})

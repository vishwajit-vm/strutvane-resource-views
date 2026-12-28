/**
 * The message catalog: every key the client uses exists, placeholders fill, and an unknown key
 * shows itself instead of an empty string.
 */
import { describe, expect, test } from 'vitest'
import { formatMessage, plainText, RESOURCE_VIEWS_MESSAGES_EN } from '../src/shared/messages.ts'

describe('messages', () => {
  test('placeholders fill; missing ones stay; unknown keys return the key', () => {
    expect(
      formatMessage(RESOURCE_VIEWS_MESSAGES_EN, 'resource-views.client.lane_count', { count: 3 }),
    ).toBe('3 cards')
    expect(
      formatMessage(RESOURCE_VIEWS_MESSAGES_EN, 'resource-views.client.dropped', { title: 'Deal' }),
    ).toContain('Moved Deal to {lane}')
    expect(formatMessage(RESOURCE_VIEWS_MESSAGES_EN, 'nope')).toBe('nope')
    expect(formatMessage(RESOURCE_VIEWS_MESSAGES_EN, 'toString')).toBe('toString')
  })

  test('every keyboard announcement has a message, and the catalog is frozen plain text', () => {
    for (const name of [
      'lifted',
      'over',
      'dropped',
      'cancelled',
      'event_lifted',
      'event_over',
      'event_dropped',
      'event_cancelled',
      'instructions',
    ])
      expect(RESOURCE_VIEWS_MESSAGES_EN[`resource-views.client.${name}`], name).toBeTypeOf('string')
    expect(Object.isFrozen(RESOURCE_VIEWS_MESSAGES_EN)).toBe(true)
    for (const [key, text] of Object.entries(RESOURCE_VIEWS_MESSAGES_EN)) {
      expect(key).toMatch(/^(?:resource-views\.[a-z_.]+|errors\.resource_views_[a-z_]+\.title)$/)
      expect(text).not.toMatch(/[<>\\]/)
    }
  })

  test('row data in placeholders loses control and bidi characters', () => {
    expect(
      formatMessage(RESOURCE_VIEWS_MESSAGES_EN, 'resource-views.client.event_over', {
        title: 'Deal\u202Eevil\u0007',
        when: 'Mon',
      }),
    ).toBe('Dealevil: Mon.')
    expect(plainText(' a\u2066b\u009fc ')).toBe('abc')
    expect([...plainText('x'.repeat(10), 5)]).toEqual(['x', 'x', 'x', 'x', '…'])
    expect(plainText('abc', 0)).toBe('…')
  })
})

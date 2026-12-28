/**
 * `config/resource-views.ts`: defaults, and a strict refusal of anything unknown or wrong, at
 * boot, naming the key and the fix.
 */
import { describe, expect, test } from 'vitest'
import { ResourceViewsConfigError } from '../src/errors.ts'
import { DEFAULT_UI_PATH, readSettings } from '../src/settings.ts'

describe('readSettings', () => {
  test('no file or an empty object: the defaults', () => {
    const defaults = { enabled: true, uiPath: '/views', navigation: true, navigationGroup: null }
    expect(readSettings(undefined)).toEqual(defaults)
    expect(readSettings(null)).toEqual(defaults)
    expect(readSettings({})).toEqual(defaults)
    expect(DEFAULT_UI_PATH).toBe('/views')
  })

  test('every setting', () => {
    expect(
      readSettings({
        enabled: false,
        uiPath: '/admin/boards',
        navigation: false,
        navigationGroup: 'Work',
      }),
    ).toEqual({
      enabled: false,
      uiPath: '/admin/boards',
      navigation: false,
      navigationGroup: 'Work',
    })
  })

  test.each([
    ['a string', 'views', /must export an object/],
    ['an array', [], /must export an object/],
    ['an unknown key', { uipath: '/x' }, /"uipath" is not a setting/],
    ['enabled as text', { enabled: 'yes' }, /enabled must be true or false/],
    ['a relative path', { uiPath: 'views' }, /uiPath must be an in-app path/],
    ['a trailing slash', { uiPath: '/views/' }, /uiPath/],
    ['a dot segment', { uiPath: '/../x' }, /uiPath/],
    ['a network path', { uiPath: '//evil.test' }, /uiPath/],
    ['navigation as a number', { navigation: 1 }, /navigation must be true or false/],
    ['an empty group', { navigationGroup: ' ' }, /navigationGroup must be non-empty text/],
    ['a group like an address', { navigationGroup: 'javascript:x' }, /must be plain text/],
  ])('refuses %s', (_name, raw, message) => {
    expect(() => readSettings(raw)).toThrow(ResourceViewsConfigError)
    expect(() => readSettings(raw)).toThrow(message)
  })
})

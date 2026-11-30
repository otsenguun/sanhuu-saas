import { escapeLike, isMutatingMethod, normalizeRoutePattern, pickEntityId, stripQuery } from './audit.helpers';

describe('audit helpers', () => {
  it('route pattern үргэлж /api-гаар эхэлнэ', () => {
    expect(normalizeRoutePattern('/api/members/:userId', '/x')).toBe('/api/members/:userId');
    expect(normalizeRoutePattern('/members/:userId', '/x')).toBe('/api/members/:userId');
    expect(normalizeRoutePattern('members', '/x')).toBe('/api/members');
    expect(normalizeRoutePattern(undefined, '/api/a/b')).toBe('/api/a/b');
    expect(normalizeRoutePattern('/apiary', '/x')).toBe('/api/apiary');
  });
  it('mutating method', () => {
    expect(isMutatingMethod('post')).toBe(true);
    expect(isMutatingMethod('GET')).toBe(false);
  });
  it('stripQuery', () => {
    expect(stripQuery('/api/a?x=1')).toBe('/api/a');
    expect(stripQuery('/api/a')).toBe('/api/a');
  });
  it('escapeLike', () => {
    expect(escapeLike('50%_a\\b')).toBe('50\\%\\_a\\\\b');
  });
  it('entityId', () => {
    expect(pickEntityId({ id: 'a', userId: 'b' }, { id: 'c' })).toBe('a');
    expect(pickEntityId({ userId: 'b' }, null)).toBe('b');
    expect(pickEntityId({}, { id: 'c' })).toBe('c');
    expect(pickEntityId({}, { id: 5 })).toBeNull();
  });
});

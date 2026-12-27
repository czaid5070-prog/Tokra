import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isBuyerStorefrontPath,
  resolveWelcomeIntroState,
} from './welcomeIntro';

test('resolveWelcomeIntroState shows first-time welcome on fresh storefront visit', () => {
  const res = resolveWelcomeIntroState({
    pathname: '/',
    search: '',
    sessionShown: null,
    hasVisited: null,
  });
  assert.equal(res.shouldShow, true);
  assert.equal(res.variant, 'first_time');
  assert.equal(res.headline, 'Welcome to Tokra');
  assert.equal(res.subline, null);
});

test('resolveWelcomeIntroState shows returning welcome when tokra_visited is 1 and session not yet shown', () => {
  const res = resolveWelcomeIntroState({
    pathname: '/',
    search: '',
    sessionShown: null,
    hasVisited: '1',
  });
  assert.equal(res.shouldShow, true);
  assert.equal(res.variant, 'returning');
  assert.equal(res.headline, 'Welcome back to Tokra');
  assert.equal(res.subline, "We've missed you.");
});

test('resolveWelcomeIntroState skips intro when sessionShown is already 1', () => {
  const res = resolveWelcomeIntroState({
    pathname: '/',
    search: '',
    sessionShown: '1',
    hasVisited: '1',
  });
  assert.equal(res.shouldShow, false);
  assert.equal(res.variant, 'skip');
});

test('resolveWelcomeIntroState never shows on Admin, Rider, or Login routes', () => {
  for (const path of ['/admin', '/admin/orders', '/rider', '/rider/shift', '/login']) {
    assert.equal(isBuyerStorefrontPath(path), false);
    const res = resolveWelcomeIntroState({
      pathname: path,
      search: '',
      sessionShown: null,
      hasVisited: null,
    });
    assert.equal(res.shouldShow, false);
    assert.equal(res.variant, 'skip');
  }
});

test('resolveWelcomeIntroState skips intro when ?autostart=1 is present', () => {
  const res = resolveWelcomeIntroState({
    pathname: '/',
    search: '?autostart=1',
    sessionShown: null,
    hasVisited: null,
  });
  assert.equal(res.shouldShow, false);
  assert.equal(res.variant, 'skip');
});

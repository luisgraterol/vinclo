import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import LoginForm from '@/components/admin/LoginForm';

vi.mock('@/app/admin/login/actions', () => ({ loginAction: vi.fn() }));

describe('LoginForm', () => {
  it('sends the intent only from the pressed button, so "Forgot your password?" is not read as a sign in', () => {
    const html = renderToStaticMarkup(createElement(LoginForm, { theme: 'light' }));
    expect(html).not.toMatch(/<input[^>]*name="intent"/);
    const intents = (html.match(/<button[^>]*name="intent"[^>]*>/g) ?? []).map((tag) => tag.match(/value="(\w+)"/)?.[1]);
    // The first submit button is the one the Enter key presses.
    expect(intents).toEqual(['signin', 'to_forgot']);
  });
});

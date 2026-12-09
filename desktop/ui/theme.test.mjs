// Theme text written into a <style> element as markup (a widget frame's document) cannot end it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { styleText } from './theme.mjs';

const { frameDocument, styleText: hostStyleText } = createRequire(import.meta.url)('../widgets/widget-frame.cjs');
const attack = ':root{--paper:#fff} .h-button::after{content:"<</style/style><script>window.adam.call(\'x\')</script>"} a{b:"</STYLE >"}';

test('no text can close the style element it is written into', () => {
  for (const escape of [styleText, hostStyleText]) {
    const text = escape(attack);
    assert.equal(text.includes('</'), false);
    assert.equal(/<\/style/i.test(text), false);
    assert.equal(text.includes('\\3c /style/style>'), true, 'the "<" is kept as its CSS escape');
    assert.equal(escape(escape(attack)), text, 'escaping twice changes nothing more');
  }
});

test('ordinary stylesheets are left as they are', () => {
  const css = '@media (width < 600px) { .h-button { content: "a < b"; background: url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\'/>") } }';
  assert.equal(styleText(css), css);
  assert.equal(styleText(undefined), '');
  assert.equal(styleText('a{background:url("data:image/svg+xml,<svg></svg>")}'), 'a{background:url("data:image/svg+xml,<svg>\\3c /svg>")}');
});

test('a widget frame carries a hostile theme as text only', () => {
  const page = frameDocument({ panelId: 'p', html: '<p>hi</p>', script: '', theme: { name: 'x', css: attack } });
  const scripts = page.match(/<script/g).length;
  const plain = frameDocument({ panelId: 'p', html: '<p>hi</p>', script: '', theme: { name: 'x', css: ':root{--paper:#fff}' } });
  assert.equal(scripts, plain.match(/<script/g).length + 1, 'the only extra "<script" is the one left inside the stylesheet text');
  const sheet = /<style id="adam-theme">([\s\S]*?)<\/style>/.exec(page)[1];
  assert.equal(sheet.includes("window.adam.call('x')"), true, 'the whole theme is still inside its style element');
  assert.equal(sheet.endsWith('a{b:"\\3c /STYLE >"}'), true);
});

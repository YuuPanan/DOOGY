const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const english = require('../plugins/iosEnglish.cjs');
const root = path.resolve(__dirname, '..');
const options = { babelrc: false, configFile: false, parserOpts: { plugins: ['typescript', 'jsx'] } };

test('all iOS app-authored labels including alerts, summaries, object keys and interpolated copy have English text', () => {
  const files = fs.readdirSync(path.join(root, 'src'), { recursive: true })
    .filter(name => /\.tsx?$/.test(name)).map(name => path.join(root, 'src', name));
  const missing = [];
  for (const filename of [...files, path.join(root, 'App.tsx')]) {
    const { ast } = babel.transformFileSync(filename, { ...options, ast: true, code: false, plugins: [english] });
    const check = (p, text) => {
      if (/\p{Script=Han}/u.test(text)) missing.push(path.relative(root, filename) + ':' + p.node.loc?.start.line + ' ' + text);
    };
    babel.traverse(ast, {
      StringLiteral(p) { check(p, p.node.value); },
      JSXText(p) { check(p, p.node.value); },
      TemplateElement(p) { check(p, p.node.value.cooked); },
      ObjectProperty(p) { if (!p.node.computed && p.node.key.type === 'Identifier') check(p, p.node.key.name); },
    });
  }
  assert.deepEqual(missing, []);
});

test('the English transform runs only on iOS and separates labels from adjacent values', () => {
  const filename = path.join(root, 'src/screens/AccountScreens.tsx');
  for (const platform of ['ios', 'android', 'web']) {
    const config = babel.loadPartialConfig({ cwd: root, filename, caller: { name: 'metro', platform } });
    assert.equal(config.options.plugins.some(p => p.value === english), platform === 'ios');
  }
  const fixture = '<Text>个人资料{person}当前账号</Text>';
  const { code } = babel.transformSync(fixture, { ...options, filename, plugins: [english] });
  assert.match(code, /Profile \{person\} Current account/i);
});

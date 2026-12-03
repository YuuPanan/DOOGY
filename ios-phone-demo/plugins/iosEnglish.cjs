const path = require('node:path');
const core = require('./english/core.json');
const accounts = require('./english/accounts.json');
const device = require('./english/device.json');
const pawch = require('./english/pawch.json');

const punctuation = { '。': '.', '；': '; ', '、': ', ', '{0}，{1}': '{0}, {1}', '：{0}': ': {0}' };
const common = { ...device, ...accounts, ...pawch, ...core, ...punctuation };

// Translate app-authored literals while bundling. Runtime values (names, notes and IDs) stay untouched.
module.exports = function iosEnglish({ types: t }) {
  return { name: 'pawch-ios-english', visitor: {
    Program(program, state) {
      const filename = path.relative(path.resolve(__dirname, '..'), state.filename).replaceAll('\\', '/');
      if (filename !== 'App.tsx' && !filename.startsWith('src/')) return;
      const section = filename.startsWith('src/pawch/') ? pawch
        : /(?:AccountScreens|CareScreens|AuthScreen|OnboardingScreen)\.tsx$|^src\/ui\//.test(filename) ? accounts
        : /(?:DeviceScreens|HomeScreen|LearningScreens|SafetyHubScreen|PetPickerScreen)\.tsx$/.test(filename) ? device : core;
      const lookup = key => Object.hasOwn(section, key) ? section[key] : Object.hasOwn(common, key) ? common[key] : undefined;
      program.traverse({
        StringLiteral({ node }) {
          const value = lookup(node.value);
          if (value !== undefined) { node.value = value; delete node.extra; }
        },
        ObjectProperty(p) {
          const { node } = p;
          if (node.computed || !t.isIdentifier(node.key)) return;
          const label = lookup(node.key.name);
          if (label !== undefined) node.key = t.stringLiteral(label);
        },
        JSXText(p) {
          const { node } = p;
          const key = node.value.trim(), value = lookup(key);
          if (value === undefined) return;
          let text = node.value.replace(key, () => value);
          if (p.getPrevSibling().isJSXExpressionContainer() && /^[A-Za-z0-9]/.test(text)) text = ' ' + text;
          if (p.getNextSibling().isJSXExpressionContainer() && /[A-Za-z0-9:]$/.test(text)) text += ' ';
          node.value = text;
          delete node.extra;
        },
        TemplateLiteral({ node }) {
          const key = node.quasis.map((q, i) => (i ? '{' + (i - 1) + '}' : '') + q.value.cooked).join('');
          const value = lookup(key);
          if (value === undefined) return;
          const markers = [...value.matchAll(/\{(\d+)\}/g)];
          if (markers.length !== node.expressions.length || markers.some((m, i) => Number(m[1]) !== i)) throw Error('Invalid interpolation in translation: ' + key);
          const parts = value.split(/\{\d+\}/);
          for (const [i, cooked] of parts.entries()) {
            const raw = cooked.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${');
            node.quasis[i].value = { raw, cooked };
          }
        },
        CallExpression({ node }) {
          if (node.arguments.length === 0 && t.isMemberExpression(node.callee) && !node.callee.computed
            && t.isIdentifier(node.callee.property, { name: 'toLocaleString' })) node.arguments.push(t.stringLiteral('en-US'));
        },
      });
    },
  } };
};

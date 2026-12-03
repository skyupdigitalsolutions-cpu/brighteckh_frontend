import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'dist-e2e', 'playwright-report', 'test-results'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      // Money guard: paise (integer minor units) must never reach the screen raw ("paid 100000"). A *_paise field or a
      // *Paise / *_paise variable rendered in JSX, interpolated into a template string or concatenated into text is an
      // error — pass it through formatPaise() (src/lib/format.ts) first. Arithmetic/comparison and props are unaffected.
      'no-restricted-syntax': ['error', ...moneyGuard()],
    },
  },
)

function moneyGuard() {
  const message = 'Raw paise shown to the user: format it with formatPaise() from src/lib/format.ts.'
  const paise = ':matches(MemberExpression[property.name=/_paise$/], Identifier[name=/(_paise|Paise)$/])'
  const raw = `:matches(${paise}, ChainExpression:has(> MemberExpression[property.name=/_paise$/]))`
  return [
    `:matches(JSXElement, JSXFragment) > JSXExpressionContainer > ${raw}`,
    `TemplateLiteral > ${raw}`,
    `BinaryExpression[operator='+']:has(> Literal[value=/./]) > ${raw}`,
    `BinaryExpression[operator='+']:has(> TemplateLiteral) > ${raw}`,
    `CallExpression[callee.property.name='toString'][arguments.length=0] > MemberExpression > ${raw}`,
  ].map((selector) => ({ selector, message }))
}

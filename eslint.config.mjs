import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist/**', '**/.test-build/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
);

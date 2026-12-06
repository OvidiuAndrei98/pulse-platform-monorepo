import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { drawerShadeColors } from '@packages/app-core/presentation/drawerDesign';
import tokens from '../../../packages/design-system/tokens.json';

const themeSource = ts.transpileModule(readFileSync(resolve(__dirname, '../src/ui/theme.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;

function loadTheme(colorTokens: Partial<typeof tokens.colors>) {
  const exports = {} as { colors: typeof import('../src/ui/theme').colors };
  runInNewContext(themeSource, {
    exports,
    require(id: string) {
      assert.equal(id, '../../../../packages/design-system/tokens.json');
      return { ...tokens, colors: colorTokens };
    },
  });
  return exports.colors;
}

test('opening a sheet can resolve its surface and gradient with the old Metro token module', () => {
  const { profilePanel, ...oldColors } = tokens.colors;
  const colors = loadTheme(oldColors);
  const shade = drawerShadeColors(colors.profilePanel);
  assert.equal(colors.profilePanel, profilePanel);
  assert.equal(shade[0], drawerShadeColors(profilePanel)[0]);
  assert.equal(colors.bg, '#000000');
});

test('the current Profile panel token takes precedence over the Metro fallback', () => {
  assert.equal(loadTheme({ ...tokens.colors, profilePanel: '#123456' }).profilePanel, '#123456');
});

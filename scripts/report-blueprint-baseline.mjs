import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { GLOBAL_BILLING } from '../src/global/billing/pricing.js';
import { PLAN_CHECKOUT_IDS } from '../src/lib/plans.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const list = (path) => readdirSync(new URL(`../${path}`, import.meta.url)).sort();
const parse = (path) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
export function buildBlueprintBaseline() {
  const app = parse('src/App.jsx');
  const imports = new Map();
  for (const node of app.statements) {
    if (!ts.isImportDeclaration(node)) continue;
    const clause = node.importClause;
    if (clause?.name) imports.set(clause.name.text, node.moduleSpecifier.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const specifier of clause.namedBindings.elements) imports.set(specifier.name.text, node.moduleSpecifier.text);
    }
  }

  function visit(node, callback) {
    callback(node);
    ts.forEachChild(node, child => visit(child, callback));
  }

  const routes = [];
  const isTag = (node) => ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);
  const attribute = (node, name) => node.attributes.properties.find(prop => prop.name?.getText() === name);
  visit(app, node => {
    if (!ts.isVariableDeclaration(node) || !node.initializer || !ts.isCallExpression(node.initializer) || node.initializer.expression.getText() !== 'lazy') return;
    visit(node.initializer, expression => {
      if (ts.isCallExpression(expression) && expression.expression.kind === ts.SyntaxKind.ImportKeyword &&
          expression.arguments[0] && ts.isStringLiteral(expression.arguments[0])) {
        imports.set(node.name.getText(), expression.arguments[0].text);
      }
    });
  });

  visit(app, node => {
    if (!isTag(node) || node.tagName.getText() !== 'Route') return;
    const path = attribute(node, 'path')?.initializer?.text ?? (attribute(node, 'index') ? '(index)' : '(layout)');
    const modules = new Set();
    const gates = [];
    let redirectTo;
    const element = attribute(node, 'element')?.initializer;
    if (element) visit(element, child => {
      if (!isTag(child)) return;
      const component = child.tagName.getText();
      if (imports.has(component)) modules.add(imports.get(component));
      if (component === 'Navigate') redirectTo = attribute(child, 'to')?.initializer?.text;
      if (component !== 'WorkspaceFeatureGate' && component !== 'GlobalFeatureGate') return;
      const feature = attribute(child, 'feature')?.initializer?.text;
      const anyOf = attribute(child, 'anyOf')?.initializer?.expression;
      const businessOnly = Boolean(attribute(child, 'businessOnly'));
      gates.push({ component, feature, anyOf: anyOf?.elements.map(item => item.text), businessOnly });
    });
    routes.push({ path, line: app.getLineAndCharacterOfPosition(node.getStart()).line + 1, modules: [...modules], gates, redirectTo });
  });

  const workspaceFeatures = [];
  visit(parse('src/lib/workspaceFeatures.js'), node => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'WORKSPACE_FEATURE_CATALOG') return;
    const items = node.initializer.arguments[0].elements;
    for (const item of items) {
      const id = item.properties.find(prop => prop.name?.getText() === 'id')?.initializer?.text;
      if (!id) throw new Error('Every workspace catalog item must have a literal ID');
      workspaceFeatures.push(id);
    }
  });

  const settings = read('supabase/config.toml');
  const edgeFunctions = [...settings.matchAll(/^\[functions\.([^\]]+)\]/gm)].map(([, slug]) => slug).sort();
  const providerPriceSettings = Object.keys(GLOBAL_BILLING).filter(country => country !== 'IN').flatMap(country =>
    [PLAN_CHECKOUT_IDS.basicMonthly, PLAN_CHECKOUT_IDS.proMonthly].map(plan => `PADDLE_PRICE_ID_${country}_${plan.toUpperCase()}`));
  const environmentExample = read('.env.example');
  if (!routes.length || !workspaceFeatures.length || !edgeFunctions.length) throw new Error('Baseline inventory is incomplete');
  for (const setting of providerPriceSettings) {
    if (!environmentExample.includes(setting)) throw new Error(`Missing documented Paddle price setting ${setting}`);
  }

  return {
    routeEntry: 'src/App.jsx',
    routes,
    workspaceFeatures: { owner: 'src/lib/workspaceFeatures.js', ids: workspaceFeatures },
    checkout: { owner: 'src/lib/paywall.jsx', cashfreePlanIds: Object.values(PLAN_CHECKOUT_IDS), paddlePriceSettingNames: providerPriceSettings },
    edgeFunctions: {
      ownerDirectory: 'supabase/functions',
      entrypoints: list('supabase/functions').filter(slug => {
        try { return list(`supabase/functions/${slug}`).includes('index.ts'); }
        catch (error) { if (error.code !== 'ENOTDIR') throw error; return false; }
      }),
      configuredSlugs: edgeFunctions,
    },
    migrations: { candidate: list('supabase/migrations').filter(file => file.endsWith('.sql')), recoveredManifest: 'supabase/recovered_remote_migrations/manifest.json' },
    featureOwnership: 'docs/architecture/MODULE-OWNERSHIP.md',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(buildBlueprintBaseline(), null, 2));
}

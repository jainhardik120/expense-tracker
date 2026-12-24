import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript-classic';

const OUTPUT = join(import.meta.dirname, '../.open-next');
const SERVER = './server-functions/default/handler.mjs';
const INLINE_IMPORT = `import("${SERVER}")`;
const MODULE_LOADER = '__loadServerModule';
const MIN_MODULE_LENGTH = 4096;
const PROGRAM_FILE = 'handler.mjs';

const entry = join(OUTPUT, 'entry.mjs');
const bundled = join(OUTPUT, 'bundled');
const server = join(OUTPUT, 'server');
const modules = join(server, 'modules');
const worker = join(OUTPUT, 'worker.js');
const handler = join(OUTPUT, SERVER);

type Wrapped = { name: string; body: ts.Block; parameters: string[] };

const wrappedModule = (declaration: ts.VariableDeclaration): Wrapped | null => {
  const { name, initializer } = declaration;
  if (
    !ts.isIdentifier(name) ||
    initializer === undefined ||
    !ts.isCallExpression(initializer) ||
    !ts.isIdentifier(initializer.expression) ||
    !/^__commonJS\d*$/.test(initializer.expression.text)
  ) {
    return null;
  }
  const [definition] = initializer.arguments;
  if (!ts.isObjectLiteralExpression(definition)) {
    return null;
  }
  const [method] = definition.properties;
  if (!ts.isMethodDeclaration(method) || method.body === undefined) {
    return null;
  }
  return {
    name: name.text,
    body: method.body,
    parameters: method.parameters.map((parameter) => parameter.name.getText()),
  };
};

const isStable = (initializer: ts.Expression | undefined) =>
  initializer !== undefined &&
  (ts.isCallExpression(initializer) ||
    ts.isArrowFunction(initializer) ||
    ts.isFunctionExpression(initializer) ||
    ts.isObjectLiteralExpression(initializer) ||
    ts.isPropertyAccessExpression(initializer));

const topLevelNames = (source: ts.SourceFile) => {
  const names = new Map<string, boolean>();
  const add = (name: ts.BindingName, stable: boolean) => {
    if (ts.isIdentifier(name)) {
      names.set(name.text, stable);
      return;
    }
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) {
        add(element.name, false);
      }
    }
  };
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        add(declaration.name, isStable(declaration.initializer));
      }
    } else if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
      names.set(statement.name.text, true);
    } else if (ts.isClassDeclaration(statement) && statement.name !== undefined) {
      names.set(statement.name.text, false);
    } else if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      if (clause?.name !== undefined) {
        names.set(clause.name.text, true);
      }
      if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
        names.set(bindings.name.text, true);
      } else if (bindings !== undefined) {
        for (const element of bindings.elements) {
          names.set(element.name.text, true);
        }
      }
    }
  }
  return names;
};

const isPropertyName = (node: ts.Identifier) => {
  const { parent } = node;
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    ((ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isPropertyDeclaration(parent)) &&
      parent.name === node) ||
    (ts.isBindingElement(parent) && parent.propertyName === node)
  );
};

const inspectBody = (body: ts.Block, names: Map<string, boolean>, checker: ts.TypeChecker) => {
  const shared = new Set<string>();
  let bound = false;
  const isShared = (node: ts.Identifier) => {
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
    const declaration = symbol?.declarations?.[0];
    return declaration !== undefined && (declaration.pos < body.pos || declaration.end > body.end);
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isIdentifier(node) &&
      names.has(node.text) &&
      !shared.has(node.text) &&
      !isPropertyName(node) &&
      isShared(node)
    ) {
      shared.add(node.text);
    }
    if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
      bound = true;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [target] = node.arguments;
      bound ||= ts.isStringLiteral(target) && !target.text.startsWith('node:');
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return { shared: [...shared], bound };
};

const readProgram = (code: string) => {
  const source = ts.createSourceFile(
    PROGRAM_FILE,
    code,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.JS,
  );
  const program = ts.createProgram(
    [PROGRAM_FILE],
    { allowJs: true, noLib: true, noResolve: true, types: [], target: ts.ScriptTarget.ESNext },
    {
      getSourceFile: (name) => (name === PROGRAM_FILE ? source : undefined),
      getDefaultLibFileName: () => 'lib.d.ts',
      writeFile: () => undefined,
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (name) => name === PROGRAM_FILE,
      readFile: () => undefined,
    },
  );
  return { source, checker: program.getTypeChecker() };
};

const splitServer = () => {
  const code = readFileSync(handler, 'utf8');
  const { source, checker } = readProgram(code);
  const names = topLevelNames(source);
  const pieces: string[] = [];
  let position = 0;
  let count = 0;
  for (const statement of source.statements.filter((item) => ts.isVariableStatement(item))) {
    for (const declaration of statement.declarationList.declarations) {
      const wrapped = wrappedModule(declaration);
      if (wrapped === null || wrapped.body.getWidth() < MIN_MODULE_LENGTH) {
        continue;
      }
      const { shared, bound } = inspectBody(wrapped.body, names, checker);
      if (bound || shared.some((name) => names.get(name) !== true)) {
        continue;
      }
      const file = `${count}.cjs`;
      const start = wrapped.body.getStart();
      const parameters = wrapped.parameters.join(',');
      const scope = `{${shared.join(',')}}`;
      writeFileSync(
        join(modules, file),
        `"use strict";module.exports=(${scope})=>function(${parameters})${code.slice(start, wrapped.body.end)};\n`,
      );
      pieces.push(
        code.slice(position, start),
        `{globalThis.${MODULE_LOADER}("./${file}")(${scope})(${parameters})}`,
      );
      position = wrapped.body.end;
      count += 1;
    }
  }
  if (count === 0) {
    throw new Error('The generated server no longer wraps its modules the way this script expects');
  }
  pieces.push(code.slice(position));
  writeFileSync(handler, pieces.join(''));
};

const source = readFileSync(worker, 'utf8');
if (!source.includes(INLINE_IMPORT)) {
  throw new Error('The generated worker no longer loads the server the way this script expects');
}

rmSync(server, { recursive: true, force: true });
mkdirSync(modules, { recursive: true });
splitServer();
writeFileSync(join(modules, 'load.cjs'), 'module.exports = (name) => require(name);\n');
writeFileSync(entry, `export { handler } from '${SERVER}';\n`);
execFileSync(
  join(import.meta.dirname, '../node_modules/.bin/wrangler'),
  ['deploy', entry, '--dry-run', '--minify', '--outdir', bundled],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
renameSync(join(bundled, 'entry.js'), join(server, 'entry.js'));
rmSync(bundled, { recursive: true });
rmSync(entry);
writeFileSync(
  worker,
  `const serverModule = ['.', 'server', 'entry.js'].join('/');
const loaderModule = ['.', 'server', 'modules', 'load.cjs'].join('/');
const loadServer = async () => {
  globalThis.${MODULE_LOADER} ??= (await import(loaderModule)).default;
  return import(serverModule);
};
${source.replace(INLINE_IMPORT, 'loadServer()')}`,
);

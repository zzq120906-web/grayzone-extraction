import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseFragment } from 'parse5';
import ts from 'typescript';

const requireModule = createRequire(import.meta.url);

const TEMPLATE = 'liko3d-game-public-lite';
const TEMPLATE_VERSION = 3;
const ENGINE_PACKAGES = ['@seastar/liko3d', '@byted/liko3d'];
const ASSET_MANIFEST_PACKAGES = ['@seastar/game-asset-manifest', '@ai-app/game-asset-manifest'];
const ASSET_MANIFEST_VIRTUAL_IDS = ASSET_MANIFEST_PACKAGES.map(name => `${name}/virtual`);
const ASSET_MANIFEST_VERSIONS = ['^0.2.31', '^0.2.25', '^0.2.24', '^0.2.23', '^0.2.22'];
const TEMPLATE_CONTRACT_FILE = 'scripts/liko3d-template-contract.json';
const TEMPLATE_OWNED_FILES = ['src/main.ts', 'vite.config.ts'];

const args = process.argv.slice(2);
const format = args.includes('--format=json') ? 'json' : 'text';
const projectArg = args.find(arg => !arg.startsWith('--')) || '.';
const root = path.resolve(projectArg);
const issues = [];
const issueKeys = new Set();
let configViewport = null;
const configDataKeys = new Set();
const configUiIds = new Set();
const sourceFacts = { scene: false, render: false };
const MAX_ISSUES = 50;
const SPEC_SECTIONS = [
  ['core-loop', '核心循环与操作'],
  ['state', '状态与流程'],
  ['world', '世界与关卡'],
  ['camera-controls', '镜头、输入与界面布局'],
  ['simulation', '模拟与碰撞'],
  ['content', 'P0 内容与参数'],
  ['assets', '素材需求'],
  ['experience', '体验与反馈'],
  ['performance', '性能与稳定性'],
  ['acceptance', '验收条件'],
];
const DEGRADE_LEVELS = ['model', 'rig', 'action'];
// Keep in sync with TRIPO_RIG_TYPES / TRIPO_ANIMATION_PRESETS in seastar-core assets/tripo.ts.
const MODEL_RIG_TYPES = ['biped', 'quadruped', 'hexapod', 'octopod', 'avian', 'serpentine', 'aquatic'];
const TRIPO_PRESETS = new Set([
  ...['idle', 'walk', 'run', 'jump', 'slash', 'shoot', 'hurt', 'fall', 'turn', 'climb', 'dive'].map(
    name => `preset:biped:${name}`
  ),
  'preset:quadruped:walk',
  'preset:hexapod:walk',
  'preset:octopod:walk',
  'preset:serpentine:march',
  'preset:aquatic:march',
]);

function relative(file) {
  return path.relative(root, file).replaceAll('\\', '/');
}

function add(code, file, message, severity = 'BLOCKER', line) {
  const item = {
    code,
    file: relative(file),
    ...(line != null ? { line } : {}),
    message: String(message).slice(0, 600),
    severity,
  };
  const key = JSON.stringify(item);
  if (!issueKeys.has(key)) {
    issueKeys.add(key);
    issues.push(item);
  }
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function readJson(file, code) {
  try {
    return JSON.parse(read(file));
  } catch (error) {
    add(code, file, error instanceof Error ? error.message : String(error));
    return null;
  }
}

function walk(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  });
}

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

function propertyName(node) {
  if (!node) return null;
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) {
    return node.text;
  }
  return null;
}

function propertyValue(object, key) {
  const property = object.properties.find(
    item => (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) && propertyName(item.name) === key
  );
  if (!property) return null;
  return ts.isPropertyAssignment(property) ? property.initializer : property.name;
}

function checkLiteralProperties(object, file, label) {
  const keys = new Set();
  for (const property of object.properties) {
    const key = ts.isPropertyAssignment(property) ? propertyName(property.name) : null;
    if (key === null || keys.has(key)) {
      add('CONFIG_LITERAL_REQUIRED', file, `${label} requires unique, non-computed property assignments.`);
    } else {
      keys.add(key);
    }
  }
}

function unwrapExpression(node) {
  let current = node;
  while (
    current &&
    (ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isParenthesizedExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

function numericValue(node) {
  const value = unwrapExpression(node);
  if (value && ts.isNumericLiteral(value)) {
    return Number(value.text);
  }
  if (
    value &&
    ts.isPrefixUnaryExpression(value) &&
    (value.operator === ts.SyntaxKind.MinusToken || value.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(value.operand)
  ) {
    const number = Number(value.operand.text);
    return value.operator === ts.SyntaxKind.MinusToken ? -number : number;
  }
  return null;
}

function stringValue(node) {
  const value = unwrapExpression(node);
  return value && ts.isStringLiteralLike(value) ? value.text : null;
}

function booleanValue(node) {
  const value = unwrapExpression(node);
  if (value?.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (value?.kind === ts.SyntaxKind.FalseKeyword) return false;
  return null;
}

function isEditableCollectionLiteral(node) {
  if (stringValue(node) !== null || booleanValue(node) !== null || node.kind === ts.SyntaxKind.NullKeyword) {
    return unwrapExpression(node) === node;
  }
  const number = numericValue(node);
  if (number !== null) return Number.isFinite(number) && unwrapExpression(node) === node;
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.every(isEditableCollectionLiteral);
  }
  if (ts.isObjectLiteralExpression(node)) {
    const keys = new Set();
    return node.properties.every(property => {
      if (!ts.isPropertyAssignment(property)) return false;
      const key = propertyName(property.name);
      if (key === null || keys.has(key)) return false;
      keys.add(key);
      return isEditableCollectionLiteral(property.initializer);
    });
  }
  return false;
}

function isPresentationOnly(contract) {
  return contract?.archetype === 'ambient-interactive' && contract.presentationOnly === true;
}

function checkConfigContract(specContract) {
  const configFile = path.join(root, 'src/config.ts');
  if (!fs.existsSync(configFile)) {
    add('CONFIG_MISSING', configFile, 'src/config.ts is required.');
    return;
  }
  const source = read(configFile);
  const sourceFile = ts.createSourceFile(configFile, source, ts.ScriptTarget.Latest, true);
  const imports = sourceFile.statements.filter(ts.isImportDeclaration);
  const manifestImport = imports.find(
    item =>
      ts.isStringLiteral(item.moduleSpecifier) &&
      ASSET_MANIFEST_VIRTUAL_IDS.includes(item.moduleSpecifier.text) &&
      item.importClause?.name?.text === 'assetManifest'
  );
  const defineImport = imports.some(
    item =>
      ts.isStringLiteral(item.moduleSpecifier) &&
      ENGINE_PACKAGES.includes(item.moduleSpecifier.text) &&
      item.importClause?.namedBindings &&
      ts.isNamedImports(item.importClause.namedBindings) &&
      item.importClause.namedBindings.elements.some(
        element =>
          element.name.text === 'defineGameConfig' && (element.propertyName || element.name).text === 'defineGameConfig'
      )
  );
  if (!manifestImport) {
    add('CONFIG_MANIFEST_IMPORT_MISSING', configFile, 'Import the template asset manifest for config.manifest.');
  }
  if (/\b(?:export\s+)?const\s+GAME_CONFIG\b/.test(source)) {
    add('CONFIG_DUPLICATE_SOURCE', configFile, 'Use config.data instead of a second GAME_CONFIG.');
  }
  let configNode = null;
  for (const statement of sourceFile.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.modifiers?.some(item => item.kind === ts.SyntaxKind.ExportKeyword)
    )
      continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'config') continue;
      const initializer = unwrapExpression(declaration.initializer);
      if (
        initializer &&
        ts.isCallExpression(initializer) &&
        ts.isIdentifier(initializer.expression) &&
        initializer.expression.text === 'defineGameConfig' &&
        initializer.arguments.length === 1
      ) {
        const value = unwrapExpression(initializer.arguments[0]);
        if (value && ts.isObjectLiteralExpression(value)) {
          configNode = value;
        }
      }
    }
  }
  if (!configNode || !defineImport) {
    add(
      'CONFIG_CONTRACT_MISSING',
      configFile,
      'Export config through defineGameConfig() with a direct object literal.'
    );
    return;
  }

  checkLiteralProperties(configNode, configFile, 'config');
  const appNode = propertyValue(configNode, 'app');
  const manifestNode = unwrapExpression(propertyValue(configNode, 'manifest'));
  const uiNode = unwrapExpression(propertyValue(configNode, 'ui'));
  const initialUiNode = unwrapExpression(propertyValue(configNode, 'initialUi'));
  const dataNode = propertyValue(configNode, 'data');
  const schemaNode = propertyValue(configNode, 'dataSchema');
  const scaffold = source.includes('LIKO3D_TEMPLATE_SCAFFOLD');
  if (!appNode || !ts.isObjectLiteralExpression(appNode)) {
    add('CONFIG_APP_INVALID', configFile, 'config.app must be a direct object literal.');
  } else if (
    ![numericValue(propertyValue(appNode, 'width')), numericValue(propertyValue(appNode, 'height'))].every(
      value => Number.isInteger(value) && value > 0 && value <= 8192
    )
  ) {
    add('CONFIG_APP_SIZE_INVALID', configFile, 'config.app requires integer width/height in 1..8192.');
  } else {
    configViewport = {
      width: numericValue(propertyValue(appNode, 'width')),
      height: numericValue(propertyValue(appNode, 'height')),
    };
    const resizeModeNode = propertyValue(appNode, 'resizeMode');
    if (resizeModeNode) {
      const resizeMode = stringValue(resizeModeNode);
      if (resizeMode !== null && !['contain', 'fill'].includes(resizeMode)) {
        add('CONFIG_APP_RESIZE_MODE_INVALID', configFile, "config.app.resizeMode must be 'contain' or 'fill'.");
      }
    }
  }
  if (!manifestNode || !ts.isIdentifier(manifestNode) || manifestNode.text !== 'assetManifest') {
    add('CONFIG_MANIFEST_INVALID', configFile, 'config.manifest must use the template assetManifest import.');
  }
  const uiIds = configUiIds;
  if (!uiNode || !ts.isObjectLiteralExpression(uiNode)) {
    add('CONFIG_UI_INVALID', configFile, 'config.ui must be a direct object literal.');
  } else {
    checkLiteralProperties(uiNode, configFile, 'config.ui');
    const invalidUiIds = [];
    for (const property of uiNode.properties) {
      const id = propertyName(property.name);
      const value = ts.isPropertyAssignment(property) ? unwrapExpression(property.initializer) : null;
      if (
        !id ||
        !value ||
        !ts.isObjectLiteralExpression(value) ||
        !propertyValue(value, 'html') ||
        !propertyValue(value, 'script')
      ) {
        invalidUiIds.push(id || '<computed>');
        continue;
      }
      uiIds.add(id);
    }
    if (invalidUiIds.length > 0) {
      add(
        'CONFIG_UI_ENTRY_INVALID',
        configFile,
        `UI entries require direct html/script fields: ${invalidUiIds.join(', ')}.`
      );
    }
    if (!scaffold && !isPresentationOnly(specContract) && uiIds.size === 0) {
      add('CONFIG_UI_MISSING', configFile, 'A game must register at least one UI scene.');
    }
  }
  if (!initialUiNode || !ts.isArrayLiteralExpression(initialUiNode)) {
    add('CONFIG_INITIAL_UI_INVALID', configFile, 'config.initialUi must be a direct string array.');
  } else {
    const initialUiIds = initialUiNode.elements.map(stringValue);
    if (initialUiIds.some(id => !id)) {
      add('CONFIG_INITIAL_UI_INVALID', configFile, 'config.initialUi entries must be string literals.');
    } else {
      const missing = initialUiIds.filter(id => !uiIds.has(id));
      if (missing.length > 0) {
        add(
          'CONFIG_INITIAL_UI_UNREGISTERED',
          configFile,
          `Initial UI is not registered in config.ui: ${missing.join(', ')}.`
        );
      }
      if (!scaffold && !isPresentationOnly(specContract) && initialUiIds.length === 0) {
        add('CONFIG_INITIAL_UI_MISSING', configFile, 'A game must show at least one initial UI scene.');
      }
    }
  }
  if (!dataNode || !ts.isObjectLiteralExpression(dataNode)) {
    add('CONFIG_DATA_INVALID', configFile, 'config.data must be a direct object literal.');
    return;
  }
  if (!schemaNode || !ts.isObjectLiteralExpression(schemaNode)) {
    add('CONFIG_DATA_SCHEMA_INVALID', configFile, 'config.dataSchema must be a direct object literal.');
    return;
  }
  checkLiteralProperties(dataNode, configFile, 'config.data');
  checkLiteralProperties(schemaNode, configFile, 'config.dataSchema');
  for (const property of dataNode.properties) {
    if (ts.isPropertyAssignment(property)) configDataKeys.add(propertyName(property.name));
  }

  const schemaProperties = schemaNode.properties.filter(ts.isPropertyAssignment);
  let tunableCount = 0;
  const gameplaySource = walk(path.join(root, 'src'))
    .filter(file => /\.[cm]?[jt]sx?$/.test(file))
    .filter(file => relative(file) !== 'src/config.ts' && !/(?:^|\/)ui\//.test(relative(file)))
    .map(read)
    .join('\n');
  const schemaLabelMissingKeys = [];

  for (const property of schemaProperties) {
    const key = propertyName(property.name);
    if (!key || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      add('CONFIG_SCHEMA_KEY_INVALID', configFile, 'dataSchema keys must be flat identifiers.');
      continue;
    }
    const fieldNode = property.initializer;
    const dataValue = propertyValue(dataNode, key);
    if (!dataValue) {
      add('CONFIG_SCHEMA_DATA_MISSING', configFile, `dataSchema.${key} has no config.data value.`);
      continue;
    }
    if (!ts.isObjectLiteralExpression(fieldNode)) {
      add('CONFIG_SCHEMA_FIELD_INVALID', configFile, `dataSchema.${key} must be an object literal.`);
      continue;
    }
    checkLiteralProperties(fieldNode, configFile, `dataSchema.${key}`);
    const readonly = booleanValue(propertyValue(fieldNode, 'readonly')) === true;
    if (!readonly) tunableCount++;
    const fieldType = stringValue(propertyValue(fieldNode, 'type'));
    if (propertyValue(fieldNode, 'type') && fieldType !== 'table') {
      add(
        'CONFIG_SCHEMA_TYPE_INVALID',
        configFile,
        `dataSchema.${key}.type only supports table; scalar types are inferred.`
      );
    }
    if (!stringValue(propertyValue(fieldNode, 'title')) || !stringValue(propertyValue(fieldNode, 'group'))) {
      schemaLabelMissingKeys.push(key);
    }
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const consumed =
      new RegExp(`\\bconfig\\.data\\.${escapedKey}\\b`).test(gameplaySource) ||
      new RegExp(`\\.data\\.get\\(\\s*['"]${escapedKey}['"]`).test(gameplaySource) ||
      new RegExp(`\\(\\s*['"]${escapedKey}['"]\\s*[,)]`).test(gameplaySource);
    if (!consumed && !readonly) {
      add(
        'CONFIG_SCHEMA_FIELD_UNUSED',
        configFile,
        `No direct gameplay read found for ${key}; verify its Store consumer and when changes take effect.`,
        'MINOR'
      );
    }

    const literal = unwrapExpression(dataValue);
    const defaultNumber = numericValue(dataValue);
    if (defaultNumber !== null) {
      const min = numericValue(propertyValue(fieldNode, 'min'));
      const max = numericValue(propertyValue(fieldNode, 'max'));
      const step = numericValue(propertyValue(fieldNode, 'step'));
      if (
        readonly &&
        Number.isFinite(defaultNumber) &&
        !['min', 'max', 'step'].some(name => propertyValue(fieldNode, name))
      )
        continue;
      if (![defaultNumber, min, max, step].every(Number.isFinite) || min >= max || step <= 0 || step > max - min) {
        add('CONFIG_SCHEMA_RANGE_INVALID', configFile, `Numeric dataSchema.${key} requires valid min, max and step.`);
      } else if (defaultNumber < min || defaultNumber > max) {
        add(
          'CONFIG_SCHEMA_DEFAULT_OUT_OF_RANGE',
          configFile,
          `config.data.${key} must stay within its declared range.`
        );
      }
    } else if (literal && (ts.isArrayLiteralExpression(literal) || ts.isObjectLiteralExpression(literal))) {
      if (!isEditableCollectionLiteral(dataValue)) {
        add(
          'CONFIG_SCHEMA_TABLE_LITERAL_REQUIRED',
          configFile,
          `Editable table ${key} must contain plain literal data, not calls, spreads, computed keys or TypeScript expressions.`
        );
      }
      const type = stringValue(propertyValue(fieldNode, 'type'));
      const columns = unwrapExpression(propertyValue(fieldNode, 'columns'));
      if (type !== 'table' || !columns || !ts.isArrayLiteralExpression(columns) || columns.elements.length === 0) {
        add(
          'CONFIG_SCHEMA_TABLE_INVALID',
          configFile,
          `Collection dataSchema.${key} requires type=table and non-empty columns.`
        );
      } else {
        const validColumns = columns.elements.every(
          column =>
            ts.isObjectLiteralExpression(column) &&
            Boolean(stringValue(propertyValue(column, 'key')) && stringValue(propertyValue(column, 'title')))
        );
        if (!validColumns) {
          add('CONFIG_SCHEMA_COLUMNS_INVALID', configFile, `Each dataSchema.${key} column requires key and title.`);
        }
        if (ts.isObjectLiteralExpression(literal)) {
          const keyColumn = columns.elements.find(
            column => ts.isObjectLiteralExpression(column) && stringValue(propertyValue(column, 'key')) === '_key'
          );
          if (
            !keyColumn ||
            !ts.isObjectLiteralExpression(keyColumn) ||
            booleanValue(propertyValue(keyColumn, 'readonly')) !== true
          ) {
            add(
              'CONFIG_SCHEMA_OBJECT_KEY_INVALID',
              configFile,
              `Object table dataSchema.${key} requires a readonly _key column.`
            );
          }
        }
      }
    } else if (
      !literal ||
      (!ts.isStringLiteralLike(literal) &&
        literal.kind !== ts.SyntaxKind.TrueKeyword &&
        literal.kind !== ts.SyntaxKind.FalseKeyword)
    ) {
      add(
        'CONFIG_DATA_VALUE_INVALID',
        configFile,
        `Editable config.data.${key} must be a literal scalar or collection.`
      );
    }
    const options = propertyValue(fieldNode, 'options');
    if (
      options &&
      (!ts.isArrayLiteralExpression(options) ||
        options.elements.length === 0 ||
        options.elements.some(item => stringValue(item) === null) ||
        new Set(options.elements.map(stringValue)).size !== options.elements.length ||
        !options.elements.some(item => stringValue(item) === stringValue(dataValue)))
    ) {
      add('CONFIG_SCHEMA_OPTIONS_INVALID', configFile, `dataSchema.${key}.options must contain its string default.`);
    }
  }
  if (!scaffold && (schemaProperties.length === 0 || tunableCount > 12)) {
    add(
      'CONFIG_TUNABLES_REVIEW',
      configFile,
      `${tunableCount} editable fields (readonly excluded). Review their usefulness; this is not a quota or a usage check.`,
      'MINOR'
    );
  }
  if (schemaLabelMissingKeys.length > 0) {
    add(
      'CONFIG_SCHEMA_LABEL_MISSING',
      configFile,
      `dataSchema fields require title and group: ${schemaLabelMissingKeys.join(', ')}.`
    );
  }
}

function checkSourceAst(file, source, isMain, isUi, program) {
  const compiled = program?.getSourceFile(file);
  const sourceFile = compiled ?? ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const rendererAliases = new Set(['WebGLRenderer']);
  const appHostAliases = new Set(['App3D']);
  const threeNamespaces = new Set();
  const threeConstructors = new Set();
  const sceneConstructors = new Set();
  const subscriptions = new Map();
  const cleanups = new Set();

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const bindings = statement.importClause?.namedBindings;
    if (ENGINE_PACKAGES.includes(statement.moduleSpecifier.text) && bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if ((element.propertyName || element.name).text === 'App3D') {
          appHostAliases.add(element.name.text);
        }
      }
    }
    if (statement.moduleSpecifier.text === 'three') {
      if (bindings && ts.isNamespaceImport(bindings)) {
        threeNamespaces.add(bindings.name.text);
      } else if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          const importedName = (element.propertyName || element.name).text;
          threeConstructors.add(element.name.text);
          if (importedName === 'Scene') sceneConstructors.add(element.name.text);
          if (importedName === 'WebGLRenderer') rendererAliases.add(element.name.text);
        }
      }
    }
  }

  const isThreeConstructor = expression => {
    if (ts.isIdentifier(expression)) {
      return threeConstructors.has(expression.text);
    }
    return (
      ts.isPropertyAccessExpression(expression) &&
      ts.isIdentifier(expression.expression) &&
      threeNamespaces.has(expression.expression.text)
    );
  };

  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      const initializer = declaration.initializer;
      if (initializer && ts.isNewExpression(initializer) && isThreeConstructor(initializer.expression)) {
        add(
          'MODULE_LEVEL_THREE_STATE',
          file,
          'Three.js objects must be owned by a Level or factory, not module scope.',
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(declaration.getStart(sourceFile)).line + 1
        );
      }
    }
  }

  const visit = node => {
    let moduleName;
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      moduleName = node.moduleSpecifier.text;
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      moduleName = node.arguments[0].text;
    }
    if (
      /^@(seastar|byted)\/liko(?:\/|$)/.test(moduleName ?? '') ||
      moduleName === 'pixi.js' ||
      moduleName?.startsWith('@pixi/')
    ) {
      add(
        'CROSS_ENGINE_IMPORT',
        file,
        `${moduleName} is not allowed in a Liko3D project.`,
        'BLOCKER',
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
      );
    }
    if (moduleName?.endsWith('.html')) {
      add(
        'HTML_IMPORT_REQUIRES_RAW',
        file,
        'Import HTML fragments with the Vite ?raw suffix.',
        'BLOCKER',
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
      );
    }
    if (!isMain && ENGINE_PACKAGES.some(name => moduleName === `${name}/debug`)) {
      add('DEBUG_IMPORT_OUTSIDE_BOOTSTRAP', file, 'Only main.ts may install the playtest Debug API.');
    }
    if (ASSET_MANIFEST_VIRTUAL_IDS.includes(moduleName) && relative(file) !== 'src/config.ts') {
      add(
        'ASSET_MANIFEST_IMPORT_OUTSIDE_CONFIG',
        file,
        'The virtual asset manifest must be injected through config.manifest.'
      );
    }
    if (ts.isStringLiteralLike(node) && /^https?:\/\//i.test(node.text)) {
      if (/\.(?:glb|gltf|png|jpe?g|webp|gif|svg|mp[34]|wav|ogg|hdr|ktx2)(?:[?#]|$)/i.test(node.text)) {
        add('SOURCE_REMOTE_ASSET_URL', file, 'Use a static assets URI for media, not a remote URL.');
      } else {
        add(
          'SOURCE_URL_REVIEW',
          file,
          'Verify this URL is an approved service endpoint, not unmanaged media.',
          'MINOR'
        );
      }
    }
    if (
      (ts.isTemplateExpression(node) && node.getText(sourceFile).includes('assets://')) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
        node.getText(sourceFile).includes('assets://')) ||
      (ts.isStringLiteralLike(node) &&
        node.text.startsWith('assets://') &&
        // Flat IDs, plus channel-only assets under assets/channels/<channel>/.
        !/^assets:\/\/(?:channels\/[a-z][a-z0-9-]*\/)?[a-z][a-z0-9-]*$/.test(node.text))
    ) {
      add('DYNAMIC_ASSET_URI', file, 'Asset URIs must be complete static flat identifiers.');
    }

    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      add(
        'UNSAFE_TYPESCRIPT',
        file,
        'Explicit any is not allowed.',
        'BLOCKER',
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
      );
    }
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && node.name.text === 'DataSchemaField') {
      add(
        'DATA_SCHEMA_TYPE_REDEFINED',
        file,
        'Use DataSchemaField from the declared Liko3D engine; do not redefine the schema protocol.'
      );
    }

    if (ts.isNewExpression(node)) {
      const constructorName = node.expression.getText(sourceFile);
      const finalName = constructorName.split('.').at(-1);
      if (
        (ts.isIdentifier(node.expression) && sceneConstructors.has(node.expression.text)) ||
        (ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'Scene' &&
          ts.isIdentifier(node.expression.expression) &&
          threeNamespaces.has(node.expression.expression.text))
      ) {
        sourceFacts.scene = true;
      }
      if (finalName && rendererAliases.has(finalName)) {
        add(
          'ENGINE_OWNERSHIP_VIOLATION',
          file,
          `${constructorName} bypasses the App3D renderer lifecycle.`,
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        );
      }
      if (finalName && appHostAliases.has(finalName)) {
        add(
          'APP3D_OWNERSHIP_VIOLATION',
          file,
          'App3D is owned by createGame(config, createLevel).',
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        );
      }
    }

    if (ts.isCallExpression(node)) {
      const callName = node.expression.getText(sourceFile);
      const finalName = callName.split('.').at(-1);
      const callReceiver = ts.isPropertyAccessExpression(node.expression)
        ? node.expression.expression.getText(sourceFile)
        : '';
      if (finalName === 'render') sourceFacts.render = true;
      if (
        ['setPixelRatio', 'setDrawingBufferSize', 'setSize'].includes(finalName) &&
        /(?:^|\.)renderer$/.test(callReceiver)
      ) {
        add(
          'RENDERER_DISPLAY_OWNERSHIP_VIOLATION',
          file,
          'App3D owns renderer pixel ratio and output size; optimize scene cost instead of overriding display resolution.',
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        );
      }
      // Only the hash-checked bootstrap may reload after a failed game.init().
      const reload = callName === 'location.reload' || callName.endsWith('.location.reload');
      if ((!isMain && reload) || finalName === 'setAnimationLoop') {
        add(
          'ENGINE_OWNERSHIP_VIOLATION',
          file,
          `${callName} bypasses the App3D lifecycle.`,
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        );
      }
      if (finalName === 'requestAnimationFrame' && !isMain && !isUi) {
        add(
          'SECONDARY_FRAME_LOOP',
          file,
          'Gameplay runs through Level.update/render; requestAnimationFrame is only for self-cleaning UI effects.',
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        );
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        add(
          'DYNAMIC_REQUIRE',
          file,
          'Dynamic require is not allowed.',
          'BLOCKER',
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
        );
      }
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        node.arguments.length >= 2 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const receiver = node.expression.expression.getText(sourceFile);
        const event = node.arguments[0].text;
        const handler = node.arguments[1].getText(sourceFile);
        const family = finalName === 'addEventListener' || finalName === 'removeEventListener' ? 'dom' : 'emitter';
        const options = node.arguments[2];
        const hasDomOptions = family === 'dom' && options !== undefined;
        let signalScoped = hasDomOptions && ts.isObjectLiteralExpression(options) && propertyValue(options, 'signal');
        if (hasDomOptions && compiled && ts.isIdentifier(options)) {
          const checker = program.getTypeChecker();
          const signal = checker.getTypeAtLocation(options).getProperty('signal');
          signalScoped =
            signal && checker.getTypeOfSymbolAtLocation(signal, options).getSymbol()?.name === 'AbortSignal';
        }
        const capture =
          options && ts.isObjectLiteralExpression(options)
            ? booleanValue(propertyValue(options, 'capture')) === true
            : booleanValue(options) === true;
        const context = family === 'emitter' ? options?.getText(sourceFile) || '' : String(capture);
        const key = `${receiver}/${family}/${event}/${handler}/${context}`;
        if (
          (finalName === 'addEventListener' || finalName === 'on') &&
          !(isUi && receiver === 'this' && finalName === 'on') &&
          !signalScoped
        ) {
          subscriptions.set(key, node);
        }
        if (finalName === 'removeEventListener' || finalName === 'off') {
          cleanups.add(key);
        }
      }
    }

    if (
      ts.isElementAccessExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'preset' &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'sound'
    ) {
      add(
        'SOUND_PRESET_DYNAMIC',
        file,
        'Dynamic sound.preset[name] is forbidden; use static sound.preset.<name>(volume?).',
        'BLOCKER',
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  for (const [key, node] of subscriptions) {
    if (!cleanups.has(key)) {
      add(
        'LISTENER_CLEANUP_MISSING',
        file,
        `No local cleanup found for ${key}; verify owner disposal or an abort-scoped subscription.`,
        'MINOR',
        sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
      );
    }
  }
}

function checkTemplate() {
  const packageFile = path.join(root, 'package.json');
  const packageJson = readJson(packageFile, 'PACKAGE_JSON_INVALID');
  if (!packageJson) {
    return;
  }
  if (packageJson.seastar?.template !== TEMPLATE || packageJson.seastar?.templateVersion !== TEMPLATE_VERSION) {
    add(
      'TEMPLATE_IDENTITY_MISMATCH',
      packageFile,
      `package.json seastar identity must be ${TEMPLATE}@${TEMPLATE_VERSION}.`
    );
  }
  const enginePackage = ENGINE_PACKAGES.find(name => packageJson.dependencies?.[name]);
  if (!enginePackage) {
    add('ENGINE_DEPENDENCY_MISSING', packageFile, `${ENGINE_PACKAGES[0]} must be listed in dependencies.`);
  }
  if (!packageJson.dependencies?.three) {
    add('ENGINE_DEPENDENCY_MISSING', packageFile, 'three must be listed in dependencies.');
  }
  const assetManifestPackage = ASSET_MANIFEST_PACKAGES.find(name => packageJson.devDependencies?.[name]);
  if (
    !assetManifestPackage ||
    !ASSET_MANIFEST_VERSIONS.includes(packageJson.devDependencies?.[assetManifestPackage])
  ) {
    add(
      'ASSET_MANIFEST_VERSION_MISMATCH',
      packageFile,
      `@seastar/game-asset-manifest must use one of the supported template ranges: ${ASSET_MANIFEST_VERSIONS.join(', ')}.`
    );
  }
  const allDependencies = {
    ...(packageJson.dependencies || {}),
    ...(packageJson.devDependencies || {}),
  };
  const expectedScripts = {
    dev: 'vite',
    build: 'tsc && vite build --logLevel error',
    'build:playtest': 'tsc && vite build --mode playtest --minify false --logLevel error',
    check: 'node scripts/liko3d-check.mjs',
  };
  for (const [name, command] of Object.entries(expectedScripts)) {
    if (packageJson.scripts?.[name] !== command) {
      add('BUILD_SCRIPT_CONTRACT_CHANGED', packageFile, `Keep scripts.${name}=${command}.`);
    }
  }
  for (const dependency of Object.keys(allDependencies)) {
    if (
      /^@(seastar|byted)\/liko(?:\/|$)/.test(dependency) ||
      dependency === 'pixi.js' ||
      dependency.startsWith('@pixi/')
    ) {
      add('CROSS_ENGINE_DEPENDENCY', packageFile, `${dependency} is not allowed in a Liko3D project.`);
    }
  }

  const mainFile = path.join(root, 'src/main.ts');
  if (!fs.existsSync(mainFile)) {
    add('MAIN_MISSING', mainFile, 'src/main.ts is required.');
    return enginePackage;
  }
  const contractFile = path.join(root, TEMPLATE_CONTRACT_FILE);
  const contract = fs.existsSync(contractFile) ? readJson(contractFile, 'TEMPLATE_CONTRACT_INVALID') : null;
  const ownedFiles =
    contract?.ownedFiles && typeof contract.ownedFiles === 'object' ? Object.keys(contract.ownedFiles).sort() : [];
  if (!contract || contract.version !== 1 || JSON.stringify(ownedFiles) !== JSON.stringify(TEMPLATE_OWNED_FILES)) {
    add('TEMPLATE_CONTRACT_INVALID', contractFile, 'Template-owned source contract is missing or invalid.');
  } else {
    for (const file of TEMPLATE_OWNED_FILES) {
      const expectedHash = contract.ownedFiles[file];
      const target = path.join(root, file);
      const actualHash = fs.existsSync(target) ? sha256(read(target)) : '<missing>';
      if (!/^[a-f0-9]{64}$/.test(expectedHash) || actualHash !== expectedHash) {
        add(
          'TEMPLATE_OWNED_FILE_MODIFIED',
          target,
          `${file} is template-owned (expected ${expectedHash.slice(0, 12)}…, got ${actualHash.slice(0, 12)}…); restore it and move game logic to config/level modules.`
        );
      }
    }
  }
  return enginePackage;
}

function containsPlaytestBridge(entry) {
  const directory = path.dirname(fs.realpathSync(entry));
  const pending = [entry];
  const visited = new Set();
  let bytes = 0;
  while (pending.length && visited.size < 64) {
    const file = fs.realpathSync(pending.pop());
    const local = path.relative(directory, file);
    if (visited.has(file) || local === '..' || local.startsWith(`..${path.sep}`) || path.isAbsolute(local)) continue;
    visited.add(file);
    const runtime = read(file);
    bytes += Buffer.byteLength(runtime);
    if (bytes > 8 * 1024 * 1024) return false;
    if (runtime.includes('Liko3D') && runtime.includes('no-rendered-view')) return true;
    const source = ts.createSourceFile(file, runtime, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const resolver = createRequire(file);
    const visit = node => {
      let specifier;
      // A side-effect import can survive even when the host bridge was compiled away.
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        if (!ts.isImportDeclaration(node) || (node.importClause && !node.importClause.isTypeOnly)) {
          specifier = stringValue(node.moduleSpecifier);
        }
      } else if (
        ts.isCallExpression(node) &&
        !ts.isExpressionStatement(node.parent) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      ) {
        specifier = stringValue(node.arguments[0]);
      }
      if (specifier?.startsWith('./') || specifier?.startsWith('../')) {
        try {
          const dependency = resolver.resolve(specifier);
          if (/\.[cm]?js$/.test(dependency)) pending.push(dependency);
        } catch {}
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return false;
}

function checkPlaytestCapability(enginePackage) {
  const requirePlaytest = args.includes('--require-playtest');
  const projectRequire = createRequire(path.join(root, 'package.json'));
  let hasBridge = false;
  try {
    if (enginePackage) hasBridge = containsPlaytestBridge(projectRequire.resolve(enginePackage));
  } catch {
    /* resolve may fail if dependency is missing */
  }
  if (requirePlaytest && !hasBridge) {
    add(
      'ENGINE_PLAYTEST_BRIDGE_MISSING',
      path.join(root, 'package.json'),
      'Installed engine has no bundled Liko3D Debug API. A production-folded host bridge cannot be restored by Vite playtest mode; request a fixed engine release, not a gameplay shim.'
    );
  } else if (!hasBridge) {
    add(
      'ENGINE_PLAYTEST_BRIDGE_UNAVAILABLE',
      path.join(root, 'package.json'),
      'Installed engine has no Debug API; playtest eval will not be available for this build.',
      'NOTE'
    );
  }
}

function checkSource(program) {
  const srcRoot = path.join(root, 'src');
  const sourceFiles = walk(srcRoot).filter(file => /\.[cm]?[jt]sx?$/.test(file));
  const sourceByFile = new Map(sourceFiles.map(file => [file, read(file)]));
  const scaffoldFile = sourceFiles.find(file => (sourceByFile.get(file) || '').includes('LIKO3D_TEMPLATE_SCAFFOLD'));
  if (scaffoldFile) {
    add('SCAFFOLD_NOT_REPLACED', scaffoldFile, 'Replace the template scaffold before delivery.');
  }
  const levelFile = path.join(srcRoot, 'level.ts');
  if (!fs.existsSync(levelFile)) {
    add('LEVEL_MISSING', levelFile, 'src/level.ts is required before delivery.');
  }
  for (const file of sourceFiles) {
    const source = sourceByFile.get(file) || '';
    const isMain = relative(file) === 'src/main.ts';
    const isUi = /(?:^|\/)ui\//.test(relative(file)) || /\bextends\s+UiScript\b/.test(source);
    checkSourceAst(file, source, isMain, isUi, program);
    for (const match of source.matchAll(/@ts-(?:ignore|expect-error|nocheck)/g)) {
      add(
        'UNSAFE_TYPESCRIPT',
        file,
        'TypeScript suppression directives are not allowed.',
        'BLOCKER',
        lineAt(source, match.index)
      );
    }
    for (const match of source.matchAll(/\bPCFSoftShadowMap\b/g)) {
      add('DEPRECATED_SHADOW_MAP', file, 'Use PCFShadowMap.', 'BLOCKER', lineAt(source, match.index));
    }
    if (/\bnew\s+(?:THREE\.)?Scene\s*\(/.test(source) && !/\.name\s*=/.test(source)) {
      add('SCENE_NAME_MISSING', file, 'Every rendered Scene should have a stable name for runtime coverage.', 'MINOR');
    }
  }

  if (!sourceFacts.scene) {
    add(
      'RENDERED_SCENE_UNVERIFIED',
      srcRoot,
      'No direct Scene construction found; verify the rendered view at runtime.',
      'MINOR'
    );
  }
  if (!sourceFacts.render) {
    add('LEVEL_RENDER_UNVERIFIED', srcRoot, 'No render call found; verify the Level render path at runtime.', 'MINOR');
  }
  checkRenderingHeuristics(srcRoot, [...sourceByFile.values()].join('\n'));
}

// Text heuristics only: each warning needs owner review, never placeholder code to silence it.
function checkRenderingHeuristics(srcRoot, all) {
  if (/\.castShadow\s*=\s*true/.test(all) && !/shadowMap\.enabled\s*=\s*true/.test(all)) {
    add('SHADOW_MAP_DISABLED', srcRoot, 'castShadow is set but renderer.shadowMap.enabled is never true.', 'MINOR');
  }
  if (/\bPointLight\b[\s\S]{0,200}?\.castShadow\s*=\s*true/.test(all)) {
    add('POINT_LIGHT_SHADOW', srcRoot, 'PointLight shadows render 6 passes; keep shadows on the key light.', 'MINOR');
  }
  if (/\bAmbientLight\b/.test(all) && !/\b(?:DirectionalLight|HemisphereLight|SpotLight)\b/.test(all)) {
    add('LIGHTING_AMBIENT_ONLY', srcRoot, 'AmbientLight alone flattens lit materials; add key light + hemisphere.', 'MINOR');
  }
  if (
    /\b(?:GLTFLoader|MeshStandardMaterial|MeshPhysicalMaterial)\b/.test(all) &&
    !/\.environment\s*=/.test(all)
  ) {
    add(
      'ENVIRONMENT_LIGHT_MISSING',
      srcRoot,
      'PBR materials without scene.environment look dark; use the rendering lighting baseline unless the style is unlit.',
      'MINOR'
    );
  }
  if (/\bTextureLoader\b/.test(all) && !/\.colorSpace\s*=/.test(all)) {
    add('TEXTURE_COLORSPACE_UNSET', srcRoot, 'Set colorSpace on loaded color textures (SRGBColorSpace).', 'MINOR');
  }
  if (/\bAnimationMixer\b/.test(all) && /\.scene\.clone\s*\(/.test(all)) {
    add('SKINNED_CLONE_UNSAFE', srcRoot, 'Clone rigged GLTF scenes with SkeletonUtils.clone, not scene.clone().', 'MINOR');
  }
}

// Host code can manage focus too. Only suggest a runtime check; never reject a scoped keyboard listener.
function checkCanvasKeyboard(program) {
  const checker = program.getTypeChecker();
  const listeners = [];
  const isGameCanvas = receiver => {
    if (ts.isIdentifier(receiver)) {
      const decl = checker.getSymbolAtLocation(receiver)?.valueDeclaration;
      if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer) return false;
      receiver = decl.initializer;
    }
    return (
      ts.isPropertyAccessExpression(receiver) &&
      receiver.name.text === 'canvas' &&
      checker.getTypeAtLocation(receiver.expression).getSymbol()?.name === 'App3D'
    );
  };
  for (const source of program.getSourceFiles()) {
    if (source.isDeclarationFile || !relative(source.fileName).startsWith('src/')) continue;
    if (!/\b(?:keydown|keyup|tabindex)\b/i.test(source.text)) continue;
    let firstListener;
    let focusConfigured = false;
    const visit = node => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === 'tabIndex' &&
        isGameCanvas(node.left.expression)
      ) {
        focusConfigured = true;
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) {
          const configures = method === 'setAttribute' && arg.text.toLowerCase() === 'tabindex';
          const listens = method === 'addEventListener' && (arg.text === 'keydown' || arg.text === 'keyup');
          if ((configures || listens) && isGameCanvas(node.expression.expression)) {
            if (configures) focusConfigured = true;
            else firstListener ??= node;
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (focusConfigured) return;
    if (firstListener) listeners.push([source, firstListener]);
  }
  for (const [source, node] of listeners) {
    add(
      'CANVAS_KEYBOARD_FOCUS_REVIEW',
      source.fileName,
      'Canvas keyboard listener with no visible canvas tabindex setup. Prefer app.keyboard for gameplay; if focus is host-managed, verify movement immediately after clicking Start.',
      'MINOR',
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
    );
  }
}

function checkTypeScript() {
  const configFile = path.join(root, 'tsconfig.json');
  if (!fs.existsSync(configFile)) {
    add('TSCONFIG_MISSING', configFile, 'tsconfig.json is required.');
    return;
  }
  const config = ts.readConfigFile(configFile, ts.sys.readFile);
  if (config.error) {
    add('TSCONFIG_INVALID', configFile, ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
    return;
  }
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, undefined, configFile);
  for (const option of ['strict', 'noUnusedLocals', 'noUnusedParameters', 'noUncheckedIndexedAccess', 'noEmit']) {
    if (parsed.options[option] !== true) {
      add('TSCONFIG_CONTRACT_CHANGED', configFile, `Keep compilerOptions.${option}=true.`);
    }
  }
  if (parsed.options.noCheck) {
    add('TSCONFIG_CONTRACT_CHANGED', configFile, 'Type checking must not be disabled with noCheck.');
  }
  const included = new Set(parsed.fileNames.map(file => path.resolve(file)));
  for (const file of walk(path.join(root, 'src')).filter(file => /\.[cm]?tsx?$/.test(file))) {
    if (!included.has(path.resolve(file))) {
      add('TSCONFIG_SOURCE_EXCLUDED', configFile, `TypeScript must include source file ${relative(file)}.`);
    }
  }
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
  checkCanvasKeyboard(program);
  for (const diagnostic of diagnostics) {
    const file = diagnostic.file?.fileName || configFile;
    const position =
      diagnostic.file && diagnostic.start !== undefined
        ? diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start)
        : undefined;
    add(
      `TS${diagnostic.code}`,
      file,
      ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
      'BLOCKER',
      position ? position.line + 1 : undefined
    );
  }
  return program;
}

function checkHtml() {
  for (const file of walk(path.join(root, 'src')).filter(file => /\.(html|css)$/.test(file))) {
    const html = read(file);
    const visit = node => {
      for (const attribute of node.attrs || []) {
        const supported =
          (node.tagName === 'img' && attribute.name === 'src') ||
          (node.tagName === 'video' && attribute.name === 'poster') ||
          (node.tagName === 'source' && attribute.name === 'src') ||
          attribute.name === 'style';
        if (attribute.value.includes('assets://') && !supported) {
          add(
            'HTML_UNSUPPORTED_ASSET_URI',
            file,
            `UiLayer cannot resolve ${node.tagName}[${attribute.name}]; use a supported static slot or pass a resolved URL.`
          );
        }
        if (/^on/i.test(attribute.name)) {
          add('HTML_UNSAFE_INTERACTION', file, 'Bind events in UiScript, not inline HTML handlers.');
        }
        if (
          ['src', 'href', 'poster', 'srcset'].includes(attribute.name) &&
          /(?:https?:)?\/\//i.test(attribute.value) &&
          !attribute.value.startsWith('assets://')
        ) {
          add('HTML_REMOTE_ASSET_URL', file, 'Use managed assets instead of remote resource URLs.');
        }
      }
      if (node.tagName === 'script') add('HTML_UNSAFE_INTERACTION', file, 'HTML fragments must not contain scripts.');
      for (const child of node.childNodes || []) visit(child);
      if (node.content) visit(node.content);
    };
    if (file.endsWith('.html')) visit(parseFragment(html));
    if (/url\(\s*["']?(?:https?:)?\/\/|@import\b/i.test(html)) {
      add('HTML_REMOTE_ASSET_URL', file, 'Use managed assets instead of remote resource URLs.');
    }
    if (file.endsWith('.css') && html.includes('assets://')) {
      add(
        'CSS_UNRESOLVED_ASSET_URI',
        file,
        'UiLayer resolves inline style and <style> fragments, not standalone CSS assets.'
      );
    }
    if (/\d(?:\.\d+)?(?:vw|vh)\b|position\s*:\s*fixed/i.test(html)) {
      add('HTML_VIEWPORT_LAYOUT', file, 'Use design-space px/% and container-relative layout.');
    }
  }
}

function uniqueStrings(value, nonEmpty = true) {
  return (
    Array.isArray(value) &&
    (!nonEmpty || value.length > 0) &&
    value.every(item => typeof item === 'string' && item.trim().length > 0) &&
    new Set(value).size === value.length
  );
}

function stringSequence(value) {
  return (
    Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string' && item.trim().length > 0)
  );
}

function readGameSpec() {
  const specFile = path.join(root, 'docs/game-spec.md');
  if (!fs.existsSync(specFile)) {
    add('SPEC_MISSING', specFile, 'docs/game-spec.md is required before delivery.');
    return null;
  }
  const source = read(specFile);
  const block = source.match(/```json\s*([\s\S]*?)```/);
  if (!block) {
    add('SPEC_CONTRACT_MISSING', specFile, 'game-spec must start with a JSON contract.');
    return null;
  }
  let contract;
  try {
    contract = JSON.parse(block[1]);
  } catch (error) {
    add('SPEC_CONTRACT_INVALID', specFile, error instanceof Error ? error.message : String(error));
    return null;
  }
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) {
    add('SPEC_CONTRACT_INVALID', specFile, 'game-spec JSON contract must be an object.');
    return null;
  }
  return { contract, specFile, source };
}

function checkGameSpec(spec) {
  if (!spec) return null;
  const { contract, specFile, source } = spec;
  const presentationOnly = isPresentationOnly(contract);
  if (
    contract.presentationOnly !== undefined &&
    (typeof contract.presentationOnly !== 'boolean' || (contract.presentationOnly && !presentationOnly))
  ) {
    add(
      'SPEC_PRESENTATION_MODE_INVALID',
      specFile,
      'presentationOnly is a boolean exception for ambient-interactive only.'
    );
  }
  if (contract.contractVersion !== 1 || contract.engine !== 'liko3d' || contract.dimension !== '3d') {
    add('SPEC_IDENTITY_INVALID', specFile, 'game-spec must declare contractVersion=1, engine=liko3d and dimension=3d.');
  }
  const archetypes = [
    'third-person-action',
    'first-person',
    'physics-sports',
    'driving',
    'strategy-defense',
    'exploration-survival',
    'puzzle-board',
    'ambient-interactive',
  ];
  if (!archetypes.includes(contract.archetype)) {
    add('SPEC_ARCHETYPE_INVALID', specFile, 'Select a supported 3D gameplay archetype.');
  }
  const viewport = contract.viewport;
  if (
    !viewport ||
    !['horizontal', 'vertical'].includes(viewport.orientation) ||
    ![viewport.width, viewport.height].every(value => Number.isInteger(value) && value > 0 && value <= 8192) ||
    (viewport.orientation === 'horizontal' ? viewport.width <= viewport.height : viewport.height <= viewport.width)
  ) {
    add('SPEC_VIEWPORT_INVALID', specFile, 'Viewport dimensions and orientation must be consistent.');
  } else if (configViewport && (configViewport.width !== viewport.width || configViewport.height !== viewport.height)) {
    add('SPEC_VIEWPORT_CONFIG_MISMATCH', specFile, 'Viewport must match config.app dimensions.');
  }
  if (
    !['fixed', 'follow', 'orbit', 'first-person'].includes(contract.camera?.mode) ||
    !['perspective', 'orthographic'].includes(contract.camera?.projection)
  ) {
    add('SPEC_CAMERA_INVALID', specFile, 'Camera mode/projection is missing or unsupported.');
  }
  if (
    !uniqueStrings(contract.controls, !presentationOnly) ||
    (!presentationOnly &&
      (!contract.controls.includes('touch') ||
        !contract.controls.some(value => ['keyboard', 'pointer', 'mouse'].includes(value))))
  ) {
    add('SPEC_CONTROLS_INVALID', specFile, 'Declare desktop and touch controls.');
  }
  if (!['variable-step', 'fixed-step', 'physics-library'].includes(contract.simulation?.mode)) {
    add('SPEC_SIMULATION_INVALID', specFile, 'Declare the simulation mode.');
  }
  if (['fixed-step', 'physics-library'].includes(contract.simulation?.mode)) {
    const { step, maxSubSteps } = contract.simulation;
    if (!Number.isFinite(step) || step <= 0 || !Number.isInteger(maxSubSteps) || maxSubSteps < 1 || maxSubSteps > 240) {
      add(
        'SPEC_FIXED_STEP_INVALID',
        specFile,
        'Fixed simulation requires finite step > 0 and integer maxSubSteps in 1..240.'
      );
    }
  }
  if (contract.simulation?.mode === 'physics-library') {
    const simulation = contract.simulation;
    const packageJson = readJson(path.join(root, 'package.json'), 'PACKAGE_JSON_INVALID');
    if (
      !simulation.library ||
      !simulation.version ||
      packageJson?.dependencies?.[simulation.library] !== simulation.version
    ) {
      add(
        'SPEC_PHYSICS_DEPENDENCY_INVALID',
        specFile,
        'Physics library/version must match the declared runtime dependency.'
      );
    }
  }
  if (
    !uniqueStrings(contract.p0) ||
    (presentationOnly
      ? !contract.p0.includes('presentation')
      : !['core-loop', 'restart'].every(id => contract.p0.includes(id)) ||
        !contract.p0.some(id => ['win-fail', 'completion', 'interaction-goal'].includes(id))) ||
    !uniqueStrings(contract.entities) ||
    !uniqueStrings(contract.sourceRefs, false)
  ) {
    add('SPEC_P0_INVALID', specFile, 'P0, entities and sourceRefs must be complete unique string arrays.');
  }
  const allowedCodeRefs = new Set(['engine-core', 'rendering', 'interaction-physics', 'assets', 'ui-audio']);
  if (
    !uniqueStrings(contract.codeRefs) ||
    !['engine-core', 'rendering', 'ui-audio'].every(item => contract.codeRefs.includes(item)) ||
    contract.codeRefs.some(item => !allowedCodeRefs.has(item))
  ) {
    add('SPEC_CODE_REFS_INVALID', specFile, 'game-spec codeRefs are incomplete or unsupported.');
  }
  if (
    !contract.debug ||
    !['dataKeys', 'actions', 'objectRoles', 'ui'].every(key => uniqueStrings(contract.debug[key], false))
  ) {
    add('SPEC_DEBUG_CONTRACT_INVALID', specFile, 'game-spec must define stable debug identifiers.');
  } else {
    for (const key of contract.debug.dataKeys) {
      if (!configDataKeys.has(key))
        add('SPEC_DEBUG_DATA_MISSING', specFile, `Debug data key ${key} is not in config.data.`);
    }
    for (const id of contract.debug.ui) {
      if (!configUiIds.has(id))
        add('SPEC_DEBUG_UI_MISSING', specFile, `Debug UI ${id} is not registered in config.ui.`);
    }
  }
  if (
    !Array.isArray(contract.acceptance) ||
    contract.acceptance.length === 0 ||
    new Set(contract.acceptance.map(item => item?.id)).size !== contract.acceptance.length ||
    contract.acceptance.some(
      item =>
        !item ||
        typeof item.id !== 'string' ||
        !item.id.trim() ||
        !stringSequence(item.path) ||
        !uniqueStrings(item.viewports) ||
        item.viewports.some(viewport => !['desktop', 'mobile'].includes(viewport)) ||
        !uniqueStrings(item.assertions)
    )
  ) {
    add('SPEC_ACCEPTANCE_INVALID', specFile, 'game-spec acceptance paths must be executable and assertable.');
  } else if (
    !['desktop', 'mobile'].every(viewport => contract.acceptance.some(item => item.viewports.includes(viewport)))
  ) {
    add('SPEC_ACCEPTANCE_VIEWPORT_MISSING', specFile, 'Acceptance as a whole must cover desktop and mobile.');
  }
  if (
    Array.isArray(contract.requiredAssets) &&
    contract.requiredAssets.some(item => item?.type !== 'procedural') &&
    (!Array.isArray(contract.codeRefs) || !contract.codeRefs.includes('assets'))
  ) {
    add('SPEC_ASSET_REFERENCE_MISSING', specFile, 'Non-procedural assets require the assets code reference.');
  }
  if (
    !Array.isArray(contract.requiredAssets) ||
    new Set(contract.requiredAssets?.map(item => item?.id)).size !== contract.requiredAssets?.length ||
    contract.requiredAssets.some(
      item =>
        !item ||
        typeof item.id !== 'string' ||
        !/^[a-z][a-z0-9-]*$/.test(item.id) ||
        typeof item.role !== 'string' ||
        !item.role.trim() ||
        typeof item.target !== 'string' ||
        !item.target.trim() ||
        typeof item.source !== 'string' ||
        !item.source.trim() ||
        typeof item.required !== 'boolean'
    )
  ) {
    add('SPEC_ASSETS_INVALID', specFile, 'game-spec requiredAssets must use structured bindings.');
  }
  const requiredById = new Map(
    (Array.isArray(contract.requiredAssets) ? contract.requiredAssets : []).map(item => [item?.id, item])
  );
  const degraded = contract.degradedAssets;
  if (
    degraded !== undefined &&
    (!Array.isArray(degraded) ||
      new Set(degraded.map(item => item?.id)).size !== degraded.length ||
      degraded.some(item => {
        const actions = requiredById.get(item?.id)?.model?.actions;
        return (
          !item ||
          !requiredById.has(item.id) ||
          !DEGRADE_LEVELS.includes(item.level) ||
          typeof item.reason !== 'string' ||
          !item.reason.trim() ||
          typeof item.fallback !== 'string' ||
          !item.fallback.trim() ||
          (item.level === 'action'
            ? !uniqueStrings(item.states) ||
              !actions ||
              typeof actions !== 'object' ||
              item.states.some(state => !Object.hasOwn(actions, state))
            : item.states !== undefined)
        );
      }))
  ) {
    add(
      'SPEC_DEGRADED_ASSETS_INVALID',
      specFile,
      'degradedAssets need one entry per requiredAssets id with level model|rig|action, reason and fallback; ' +
        'action entries list states declared in model.actions, rig/model entries omit states.'
    );
  }
  const assetTypes = ['image', 'music', 'sfx', 'video', 'model3d', 'procedural'];
  for (const binding of Array.isArray(contract.requiredAssets) ? contract.requiredAssets : []) {
    if (binding && !assetTypes.includes(binding.type)) {
      add(
        'SPEC_ASSETS_INVALID',
        specFile,
        `requiredAssets[${binding.id}].type must be one of ${assetTypes.join(', ')}; received ${JSON.stringify(binding.type)}.`
      );
    }
    if (binding?.type === 'model3d') checkModelContract(binding, specFile);
  }
  // Specs use plain level-2 headings; legacy anchors remain valid for amended older specs.
  const headings = [...source.matchAll(/^##\s+(.+)$/gm)].map(match => match[1].trim());
  for (const [id, title] of SPEC_SECTIONS) {
    if (!headings.some(heading => heading.startsWith(title)) && !source.includes(`id="${id}"`)) {
      add('SPEC_SECTION_MISSING', specFile, `game-spec is missing section "## ${title}".`);
    }
  }
  return contract;
}

function checkModelContract(binding, specFile) {
  const model = binding.model;
  if (model === undefined) {
    add(
      'SPEC_MODEL_CONTRACT_MISSING',
      specFile,
      `Model ${binding.id} should declare model.size/anchor/rig/actions as the shared scale and action source.`,
      'MINOR'
    );
    return;
  }
  const actions = model && typeof model.actions === 'object' && !Array.isArray(model.actions) ? model.actions : null;
  const actionValues = actions ? Object.values(actions) : [];
  const valid =
    model &&
    typeof model === 'object' &&
    ['height', 'length', 'width'].includes(model.size?.axis) &&
    Number.isFinite(model.size?.meters) &&
    model.size.meters > 0 &&
    ['bottom', 'center'].includes(model.anchor) &&
    (model.rig === 'none' || MODEL_RIG_TYPES.includes(model.rig)) &&
    (model.actions === undefined || actions) &&
    actionValues.every(value => typeof value === 'string' && value.trim()) &&
    (model.rig !== 'none' || actionValues.every(value => value === 'procedural')) &&
    actionValues.every(
      value => !value.startsWith('preset:') || (TRIPO_PRESETS.has(value) && value.startsWith(`preset:${model.rig}:`))
    ) &&
    (model.faceLimit === undefined ||
      (Number.isInteger(model.faceLimit) && model.faceLimit >= 50 && model.faceLimit <= 20000));
  if (!valid) {
    add(
      'SPEC_MODEL_CONTRACT_INVALID',
      specFile,
      `Model ${binding.id} contract is invalid: size {axis,meters}, anchor bottom|center, supported rig|none, ` +
        'actions as state -> supported preset of that rig, user clip name or procedural, faceLimit 50..20000.'
    );
  }
}

function checkAssets(specContract) {
  const files = {};
  const assetFiles = [...walk(path.join(root, 'src')), ...walk(path.join(root, 'assets'))];
  for (const file of assetFiles) {
    const rel = relative(file);
    if (/\.(?:json|ts|tsx|js|jsx|html|css)$/.test(rel)) {
      files[`/${rel}`] = read(file);
    }
  }
  try {
    let manifestModule;
    for (const name of ASSET_MANIFEST_PACKAGES) {
      try {
        manifestModule = requireModule(name);
        break;
      } catch (error) {
        if (error?.code !== 'MODULE_NOT_FOUND') throw error;
      }
    }
    if (!manifestModule) {
      throw new Error('Missing @seastar/game-asset-manifest dependency.');
    }
    const { buildAssetProjectSnapshot } = manifestModule;
    const snapshot = buildAssetProjectSnapshot(files);
    for (const issue of snapshot.unresolvedReferences) {
      add(
        'ASSET_REFERENCE_UNRESOLVED',
        path.join(root, issue.reference.filePath),
        issue.message,
        'BLOCKER',
        issue.reference.line
      );
    }
    const descriptorById = new Map(snapshot.descriptors.map(item => [item.id, item.descriptor]));
    const degradedById = new Map(
      (Array.isArray(specContract?.degradedAssets) ? specContract.degradedAssets : []).map(item => [item?.id, item])
    );
    for (const binding of Array.isArray(specContract?.requiredAssets) ? specContract.requiredAssets : []) {
      const degraded = degradedById.get(binding?.id);
      if (!binding?.required || binding.type === 'procedural' || degraded?.level === 'model') {
        continue;
      }
      const descriptor = descriptorById.get(binding.id);
      if (descriptor?.type === 'model3d' && degraded?.level !== 'rig') {
        checkModelActions(binding, descriptor.meta || {}, degraded);
      }
      if (!descriptor) {
        add(
          'REQUIRED_ASSET_MISSING',
          path.join(root, `assets/${binding.id}.json`),
          `Required asset ${binding.id} for ${binding.target} is missing.`
        );
      } else if (descriptor.type !== binding.type) {
        add(
          'REQUIRED_ASSET_TYPE_MISMATCH',
          path.join(root, `assets/${binding.id}.json`),
          `Expected ${binding.type}, received ${descriptor.type}.`
        );
      } else if (!snapshot.references.some(reference => reference.assetId === binding.id)) {
        add(
          'REQUIRED_ASSET_UNUSED',
          path.join(root, `assets/${binding.id}.json`),
          `Required asset ${binding.id} is registered but has no source binding for ${binding.target}.`
        );
      }
    }
  } catch (error) {
    add('ASSET_DESCRIPTOR_INVALID', path.join(root, 'assets'), error instanceof Error ? error.message : String(error));
  }
}

function checkModelActions(binding, meta, degraded) {
  const model = binding.model;
  if (!model || typeof model !== 'object' || model.rig === 'none' || !MODEL_RIG_TYPES.includes(model.rig)) {
    return;
  }
  const file = path.join(root, `assets/${binding.id}.json`);
  if (meta.rigged === false) {
    add('REQUIRED_RIG_MISSING', file, `Model ${binding.id} requires rig ${model.rig} but the GLB has no skeleton.`);
    return;
  }
  if (!Array.isArray(meta.animations) || !model.actions || typeof model.actions !== 'object') {
    return;
  }
  const skipped = new Set(degraded?.level === 'action' && Array.isArray(degraded.states) ? degraded.states : []);
  const wanted = Object.entries(model.actions).filter(
    ([state, value]) => !skipped.has(state) && value !== 'procedural'
  );
  // Retargeted clip names are provider-defined, so presets are checked by count and user clips by name.
  const presets = new Set(wanted.map(([, value]) => value).filter(value => String(value).startsWith('preset:')));
  const clipNames = new Set(meta.animations.map(item => item?.name));
  const missingClips = wanted.filter(([, value]) => !String(value).startsWith('preset:') && !clipNames.has(value));
  if (presets.size > meta.animations.length || missingClips.length) {
    add(
      'REQUIRED_ACTION_MISSING',
      file,
      `Model ${binding.id} lacks clips for ${
        missingClips.map(([state]) => state).join(', ') || `${presets.size} presets`
      }; retarget the full action set or register an action degradation.`
    );
  }
}

async function checkChannels() {
  if (!fs.existsSync(path.join(root, 'src/channels/index.ts'))) {
    return;
  }
  const auditFile = path.join(root, '.agents/skills/seastar-runtime/templates/audit-channels.mjs');
  if (!fs.existsSync(auditFile)) {
    add('CHANNEL_AUDIT_MISSING', path.join(root, 'src/channels'), 'Channel modules require the seastar-runtime audit helper.');
    return;
  }
  const { auditChannelBoundaries } = await import(pathToFileURL(auditFile).href);
  for (const finding of auditChannelBoundaries(root)) {
    add('CHANNEL_BOUNDARY', finding.file, finding.message);
  }
}

async function checkRanking() {
  const helper = path.join(root, 'src/aipa/gameRanking.ts');
  if (!fs.existsSync(helper)) {
    return;
  }
  const auditFile = path.join(root, '.agents/skills/seastar-runtime/templates/audit-game-ranking.mjs');
  if (!fs.existsSync(auditFile)) {
    add('RANKING_AUDIT_MISSING', helper, 'Installed ranking integration requires the seastar-runtime audit helper.');
    return;
  }
  const { auditGameRankingIntegration } = await import(pathToFileURL(auditFile).href);
  const findings = auditGameRankingIntegration(root);
  for (const finding of findings) {
    add('RANKING_INTEGRATION_INVALID', finding.file || helper, finding.message);
  }
}

function output() {
  const errors = issues.filter(issue => issue.severity === 'BLOCKER' || issue.severity === 'MAJOR');
  const warnings = issues.filter(issue => issue.severity === 'MINOR' || issue.severity === 'NOTE');
  const result = {
    version: 1,
    scope: args.includes('--assets-only') ? 'assets' : 'game',
    status: errors.length ? 'FAIL' : 'PASS',
    errorCount: errors.length,
    warningCount: warnings.length,
    errors: errors.slice(0, MAX_ISSUES),
    warnings: warnings.slice(0, Math.max(0, MAX_ISSUES - errors.length)),
    ...(issues.length > MAX_ISSUES ? { truncatedIssueCount: issues.length - MAX_ISSUES } : {}),
  };
  if (format === 'json') {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    for (const issue of issues) {
      console.error(`${issue.file}${issue.line != null ? `:${issue.line}` : ''} [${issue.code}] ${issue.message}`);
    }
    if (!issues.length) {
      console.log('Liko3D check passed.');
    }
  }
  if (errors.length) {
    process.exitCode = 1;
  }
}

try {
  if (args.includes('--assets-only')) {
    checkAssets(null);
  } else {
    checkPlaytestCapability(checkTemplate());
    const spec = readGameSpec();
    checkConfigContract(spec?.contract);
    const program = checkTypeScript();
    checkSource(program);
    checkHtml();
    const specContract = checkGameSpec(spec);
    checkAssets(specContract);
    await checkRanking();
    await checkChannels();
  }
  output();
} catch (error) {
  add(
    'CHECKER_INTERNAL_ERROR',
    path.join(root, 'scripts/liko3d-check.mjs'),
    error instanceof Error ? error.message : String(error)
  );
  output();
}

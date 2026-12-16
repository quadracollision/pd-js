import { formatPdBoxAtom } from './pd-message.mjs';
import { pdStatements, pdStatementTokens, unescapePdAtom } from './pd-source.mjs';

const boxes = new Set(['obj', 'msg', 'text', 'floatatom', 'symbolatom', 'listbox', 'scalar', 'array', 'restore']);
const atom = (token) => unescapePdAtom(unescapePdAtom(token));
const aliasName = (name) => /^[A-Za-z_][\w.~+-]*$/.test(name ?? '') && !['define', 'import'].includes(name);
const directoryOf = (path) => path.slice(0, path.lastIndexOf('/'));
const projectFile = (path) => path.replace(/^\/project-\d+\//, '');

function relativeFile(directory, file) {
  if (!file || file.startsWith('/')) return;
  const parts = directory.split('/');
  for (const part of file.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length <= 2) return;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}

function declarations(source, fail) {
  const stack = [], canvases = [];
  const definitions = new Map(), imports = [];
  for (const [statement] of pdStatements(source)) {
    const [category, kind, ...args] = pdStatementTokens(statement);
    if (category === '#N' && kind === 'canvas') {
      const canvas = { nodes: [], incoming: new Map() };
      stack.push(canvas);
      canvases.push(canvas);
      continue;
    }
    if (category !== '#X') continue;
    if (kind === 'restore') stack.pop();
    const canvas = stack.at(-1);
    if (!canvas) continue;
    if (kind === 'connect') {
      const [from, , to, inlet] = args.map(Number);
      if (inlet === 0) {
        const wires = canvas.incoming.get(to) ?? [];
        wires.push(from);
        canvas.incoming.set(to, wires);
      }
    } else if (boxes.has(kind)) {
      canvas.nodes.push(kind === 'obj' ? args.slice(2) : undefined);
    }
  }

  for (const { nodes, incoming } of canvases) {
    for (const [index, node] of nodes.entries()) {
      if (!node?.length) continue;
      const kind = atom(node[0]);
      if (kind !== 'define' && kind !== 'import') continue;
      const args = node.slice(1).map(atom);
      if (kind === 'import') imports.push(args);
      if (kind !== 'define' || !args.length) continue;
      const [name] = args;
      if (!aliasName(name) || args.length !== 1) {
        fail('[define] expects one alias name.');
        continue;
      }
      const wires = incoming.get(index) ?? [];
      if (!wires.length) continue;
      const target = nodes[wires[0]];
      if (wires.length !== 1 || !target?.length || ['define', 'import', 'pd', 'declare'].includes(atom(target[0]))) {
        fail(`Connect one object outlet to [define ${name}].`);
        continue;
      }
      if (definitions.has(name)) {
        fail(`Multiple definitions for [${name}].`);
        definitions.set(name, null);
      } else definitions.set(name, target);
    }
  }
  return { definitions, imports };
}

function selectedAliases(library, settings, fail) {
  if (!settings.length) return library;
  const [mode, ...names] = settings;
  const selected = new Map();
  if (mode === 'only' && names.length && names.every(aliasName)) {
    for (const name of names) {
      if (library.has(name)) selected.set(name, library.get(name));
      else fail(`Library has no [${name}] definition.`);
    }
  } else if (mode === 'rename' && names.length === 2 && names.every(aliasName)) {
    const [oldName, newName] = names;
    if (!library.has(oldName)) fail(`Library has no [${oldName}] definition.`);
    else selected.set(newName, library.get(oldName));
  } else {
    fail('[import] accepts a patch path followed by optional "only name ..." or "rename old new".');
  }
  return selected;
}

export function createRosettaStoned(read) {
  const parsed = new Map(), scopes = new Map();

  function patch(file) {
    if (parsed.has(file)) return parsed.get(file);
    const source = read(file);
    const errors = new Set();
    const fail = (message) => errors.add(`Rosetta Stoned in ${projectFile(file)}: ${message}`);
    const info = source === undefined ? undefined : { ...declarations(source, fail), errors };
    parsed.set(file, info);
    return info;
  }

  function scope(file, ancestors = new Set()) {
    if (scopes.has(file)) return scopes.get(file);
    const aliases = new Map(), conflicts = new Set(), errors = new Set();
    const result = { aliases, errors };
    const info = patch(file);
    if (!info) return result;
    const fail = (message) => errors.add(`Rosetta Stoned in ${projectFile(file)}: ${message}`);
    for (const error of info.errors) errors.add(error);
    const seen = new Set([...ancestors, file]);
    const add = (name, record) => {
      if (aliases.has(name) || conflicts.has(name)) {
        aliases.delete(name);
        conflicts.add(name);
        fail(`Conflicting [${name}] definitions. Use "only" or "rename" on an import.`);
      } else aliases.set(name, record);
    };
    for (const [name, tokens] of info.definitions) {
      if (tokens) add(name, { file, name, tokens });
      else conflicts.add(name);
    }
    for (const [filename, ...settings] of info.imports) {
      if (!filename) continue;
      const library = relativeFile(directoryOf(file), filename);
      if (!filename.endsWith('.pd') || !library || !patch(library)) {
        fail(`Can't find ${filename} in the project. Import a relative .pd path.`);
        continue;
      }
      if (seen.has(library)) {
        fail(`Import cycle through ${projectFile(library)}.`);
        continue;
      }
      const imported = scope(library, seen);
      for (const error of imported.errors) errors.add(error);
      for (const [name, record] of selectedAliases(imported.aliases, settings, fail)) add(name, record);
    }
    // A scope with an import cycle may depend on where the traversal started.
    if (!errors.size || !ancestors.size) scopes.set(file, result);
    return result;
  }

  function expand(record, caller, visited = new Set()) {
    if (visited.has(record)) {
      throw new Error(`Rosetta Stoned in ${projectFile(record.file)}: Alias cycle through [${record.name}].`);
    }
    const [selector, ...args] = record.tokens;
    const name = atom(selector);
    const next = scope(record.file).aliases.get(name);
    if (next) {
      visited.add(record);
      return [...expand(next, caller, visited), ...args];
    }
    if (directoryOf(record.file) !== directoryOf(caller)) {
      const abstraction = [`${name}.pd`, `${name}/${name}.pd`]
        .map((path) => relativeFile(directoryOf(record.file), path))
        .find((path) => path && read(path) !== undefined);
      if (abstraction) return [formatPdBoxAtom(formatPdBoxAtom(abstraction.slice(0, -3))), ...args];
    }
    return record.tokens;
  }

  return {
    clear() {
      parsed.clear();
      scopes.clear();
    },
    diagnostics(file) {
      const { aliases, errors } = scope(file);
      const result = new Set(errors);
      for (const record of aliases.values()) {
        try {
          expand(record, file);
        } catch (error) {
          result.add(error.message);
        }
      }
      return [...result];
    },
    target(directory, filename, name) {
      if (!/^\/project-\d+(?:\/|$)/.test(directory) || !aliasName(name)) return;
      const file = relativeFile(directory, filename.endsWith('.pd') ? filename : `${filename}.pd`);
      if (!file) return;
      const record = scope(file).aliases.get(name);
      return record && expand(record, file).join(' ');
    },
  };
}

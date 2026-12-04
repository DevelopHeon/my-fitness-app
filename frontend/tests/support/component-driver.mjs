import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

export const require = createRequire(import.meta.url);

export function load(file, globals = {}, imports = {}) {
  const filename = path.resolve(fs.existsSync(file) ? file : file.replace(/\.ts$/, ".tsx"));
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loadedModule = { exports: {} };
  // Share Error across test modules as in the browser's single JavaScript realm.
  vm.runInNewContext(output, { module: loadedModule, exports: loadedModule.exports, process, console, Headers, FormData, Error,
    require: (name) => {
      if (Object.hasOwn(imports, name)) return imports[name];
      if (name.startsWith("@/")) return load("src/" + name.slice(2) + ".ts", globals, imports);
      if (name.startsWith(".")) return load(path.resolve(path.dirname(filename), name) + ".ts", globals, imports);
      return require(name);
    },
    ...globals }, { filename });
  return loadedModule.exports;
}

// Exercise handlers on the real component with persistent state, without mocking its child rows.
export function componentDriver(file, props, imports = {}, globals = {}) {
  const states = [];
  const refs = [];
  let stateIndex = 0;
  let refIndex = 0;
  let effects = [];
  let effectIndex = 0;
  let callbackIndex = 0;
  const callbacks = [];
  const effectStates = [];
  const hooks = {
    ...require("react"),
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial;
      return [states[index], (value) => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
    },
    useRef(initial) {
      const index = refIndex++;
      refs[index] ??= { current: initial };
      return refs[index];
    },
  };
  hooks.useMemo = (factory) => factory();
  hooks.useSyncExternalStore = (subscribe, getSnapshot) => getSnapshot();
  hooks.useCallback = (callback, deps) => {
    const index = callbackIndex++;
    const previous = callbacks[index];
    if (!previous || deps.some((value, position) => !Object.is(value, previous.deps[position]))) {
      callbacks[index] = { callback, deps };
    }
    return callbacks[index].callback;
  };
  hooks.useEffect = (effect, deps) => {
    const index = effectIndex++;
    const previous = effectStates[index];
    if (!previous || deps.some((value, position) => !Object.is(value, previous.deps[position]))) {
      effects.push(() => {
        previous?.cleanup?.();
        effectStates[index] = { deps, cleanup: effect() };
      });
    }
  };
  const Component = load(file, globals, { ...imports, react: hooks }).default;
  function render() {
    stateIndex = 0;
    refIndex = 0;
    effects = [];
    effectIndex = 0;
    callbackIndex = 0;
    return Component(props);
  }
  return { render, flushEffects() { for (const effect of effects) effect(); } };
}

export function elements(node, predicate) {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((child) => elements(child, predicate));
  return [...(predicate(node) ? [node] : []), ...elements(node.props?.children, predicate)];
}

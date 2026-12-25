/**
 * Lightweight ESM export transformer for running user scripts inside isolated-vm.
 *
 * Why: isolated-vm evaluates scripts cleanly via Script/Module without exposing Node's
 * module resolver. Transforming `export const/let/var/function/async function` declarations
 * into an explicit `__exports__` object keeps scripts standard ESM while strictly blocking
 * `import` statements that might attempt to load host modules.
 */

const IMPORT_STATEMENT_RE = /^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"][^'"]+['"]/m;

/**
 * Transform an ESM script source into a runnable wrapper returning `{ configure, produce }`.
 * Throws if unsupported `import` statements are present.
 */
export function transformUserScript(sourceCode) {
  const code = String(sourceCode || '');

  if (IMPORT_STATEMENT_RE.test(code)) {
    throw new Error(
      'External "import" statements are not allowed in sandbox scripts. Use the injected "lib" API instead.',
    );
  }

  const exportedNames = new Set();

  let transformed = code
    // export async function name(...)
    .replace(
      /\bexport\s+async\s+function\s+([A-Za-z_$][\w$]*)/g,
      (_, name) => {
        exportedNames.add(name);
        return `async function ${name}`;
      },
    )
    // export function name(...)
    .replace(
      /\bexport\s+function\s+([A-Za-z_$][\w$]*)/g,
      (_, name) => {
        exportedNames.add(name);
        return `function ${name}`;
      },
    )
    // export const|let|var name = ...
    .replace(
      /\bexport\s+(const|let|var)\s+([A-Za-z_$][\w$]*)/g,
      (_, decl, name) => {
        exportedNames.add(name);
        return `${decl} ${name}`;
      },
    )
    // export { a, b as c }
    .replace(/\bexport\s*\{([^}]+)\}\s*;?/g, (_, list) => {
      const bindings = list
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => {
          const [local, alias] = item.split(/\s+as\s+/).map((s) => s.trim());
          return `__exports__[${JSON.stringify(alias || local)}] = ${local};`;
        });
      return bindings.join('\n');
    });

  const exportLines = Array.from(exportedNames).map(
    (name) => `__exports__[${JSON.stringify(name)}] = ${name};`,
  );

  // Fallback binding for legacy/example top-level declarations without `export`
  exportLines.push(
    `if (!__exports__.configure && typeof configure === 'function') __exports__.configure = configure;`,
    `if (!__exports__.produce && typeof produce === 'function') __exports__.produce = produce;`,
  );

  return `
    const __exports__ = {};
    ${transformed}
    ${exportLines.join('\n')}
    return __exports__;
  `;
}

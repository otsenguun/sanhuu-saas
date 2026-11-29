/**
 * Jest transformer: ESM-only node_modules (@nestjs/jwt, @nestjs/config, @nestjs/event-emitter v12)
 * -г CommonJS болгоно. Node < 24.9 дээр Jest нь require(esm)-ийг дэмждэггүй тул хэрэгтэй.
 * (Апп өөрөө Node 22.12+-ийн native require(esm)-ээр ажилладаг — зөвхөн тестэд.)
 */
const ts = require('typescript');

module.exports = {
  process(sourceText, sourcePath) {
    const { outputText } = ts.transpileModule(sourceText, {
      fileName: sourcePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        allowJs: true,
      },
    });
    return { code: outputText };
  },
};

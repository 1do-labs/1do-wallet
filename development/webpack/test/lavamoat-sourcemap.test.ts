import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { sources } from 'webpack';
import { SourceMapConsumer } from 'source-map';

const { wrapGenerator } = require(
  join(dirname(require.resolve('@lavamoat/webpack')), 'buildtime/generator.js'),
);

describe('LavaMoat transformed module source maps', () => {
  for (const comment of [
    "// import('example')",
    "// eval('example')",
    '// <!-- example -->',
    "// import('first') and eval('second')",
  ]) {
    it(`preserves original error positions after transforming ${comment}`, async () => {
      const original = `${comment}\nthrow new Error("mapped error");\n`;
      const generator = {
        generate: () => new sources.OriginalSource(original, 'fixture.js'),
      };
      const wrapping = wrapGenerator({
        excludes: [],
        runChecks: true,
        PROGRESS: { done: () => true, report: () => undefined },
      });
      wrapping.enableGeneratorWrapping({
        getIdentifierForPath: () => 'fixture',
      });
      const wrapped = wrapping.generatorHookHandler(generator);
      const output = wrapped.generate(
        {
          resource: '/fixture.js',
          loaders: [],
          rawRequest: './fixture.js',
          buildInfo: { strict: false },
        },
        { runtimeRequirements: new Set() },
      );
      const generated = output.source().toString();
      assert.ok(!generated.includes(comment));
      const lines = generated.split('\n');
      const lineIndex = lines.findIndex((line: string) =>
        line.includes('new Error'),
      );
      assert.ok(lineIndex >= 0);
      const map = output.map();
      assert.ok(map, 'transformed modules must retain their source map');
      const consumer = await new SourceMapConsumer(map);
      try {
        const position = consumer.originalPositionFor({
          line: lineIndex + 1,
          column: lines[lineIndex].indexOf('new Error'),
        });
        assert.equal(position.source, 'fixture.js');
        assert.equal(position.line, 2);
        const content = consumer.sourceContentFor('fixture.js');
        assert.ok(content, 'transformed modules retain their source content');
        assert.ok(content.includes('new Error'));
      } finally {
        consumer.destroy();
      }
    });
  }
});

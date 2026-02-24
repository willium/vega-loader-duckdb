import { describe, expect, test } from 'bun:test';
import DuckDB from 'duckdb';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs, runCLI } from '../src/cli.ts';

describe('vega-loader-duckdb CLI', () => {
  test('parseArgs should build a table query', () => {
    const parsed = parseArgs(
      ['--db', 'demo.duckdb', '--table', 'weather', '--name', 'source', '--method', 'stream'],
      { readFile: () => '' }
    );

    expect(parsed.dbPath).toBe('demo.duckdb');
    expect(parsed.sql).toBe('SELECT * FROM "weather"');
    expect(parsed.datasetName).toBe('source');
    expect(parsed.method).toBe('stream');
  });

  test('parseArgs should reject conflicting selectors', () => {
    expect(() => parseArgs(
      ['--db', 'demo.duckdb', '--table', 'weather', '--sql', 'SELECT 1'],
      { readFile: () => '' }
    )).toThrow('Use only one of --table/--view, --sql, or --query-file.');
  });

  test('runCLI should output named dataset JSON', async () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'vega-loader-duckdb-'));
    const dbPath = join(tmpRoot, 'demo.duckdb');
    const outPath = join(tmpRoot, 'out.json');

    const db = new DuckDB.Database(dbPath);
    const connection = db.connect();
    await runSQL(connection, 'CREATE TABLE cities(name TEXT, pop INTEGER)');
    await runSQL(connection, "INSERT INTO cities VALUES ('Paris', 2148000), ('Chicago', 2697000)");
    await closeConnection(connection);
    await closeDatabase(db);

    let stderrText = '';
    const exitCode = await runCLI(
      ['--db', dbPath, '--table', 'cities', '--name', 'cities', '--out', outPath, '--pretty'],
      {
        stdout: () => {},
        stderr: (text: string) => {
          stderrText += text;
        },
        readFile: (path: string) => readFileSync(path, 'utf8'),
        writeFile: (path: string, text: string) => writeFileSync(path, text, 'utf8')
      }
    );

    expect(exitCode).toBe(0);
    expect(stderrText).toBe('');

    const result = JSON.parse(readFileSync(outPath, 'utf8'));
    expect(result.name).toBe('cities');
    expect(result.values.length).toBe(2);
    expect(result.values[0].name).toBe('Paris');
  });
});

function runSQL(connection: { run: (sql: string, cb: (err: unknown) => void) => void }, sql: string) {
  return new Promise<void>((resolve, reject) => {
    connection.run(sql, (err: unknown) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

function closeConnection(connection: { close: (cb: (err: unknown) => void) => void }) {
  return new Promise<void>((resolve) => {
    connection.close(() => resolve());
  });
}

function closeDatabase(db: { close: (cb: (err: unknown) => void) => void }) {
  return new Promise<void>((resolve) => {
    db.close(() => resolve());
  });
}

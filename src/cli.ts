#!/usr/bin/env node
import DuckDB from 'duckdb';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, type DuckDBConnectionLike, type QueryMethod } from './index.js';

interface ParsedArgs {
  dbPath: string;
  sql: string;
  outPath?: string;
  datasetName?: string;
  pretty: boolean;
  method: QueryMethod;
  help: boolean;
}

type IO = {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  readFile: (path: string) => string;
  writeFile: (path: string, text: string) => void;
};

type ConnectionWithAll = DuckDBConnectionLike & {
  all?: (sql: string, callback: (err: unknown, rows: Record<string, unknown>[]) => void) => void;
};

const HELP_TEXT = `Usage:
  vega-loader-duckdb --db <file.duckdb> (--table <name> | --view <name> | --sql <query> | --query-file <file.sql>) [options]

Options:
  -d, --db <path>         DuckDB database file path.
  -t, --table <name>      Table or view name to query (expands to SELECT * FROM "<name>").
  -v, --view <name>       View name alias for --table.
  -q, --sql <query>       SQL query text.
  -f, --query-file <path> Path to a .sql file.
  -n, --name <dataset>    Wrap output for Vega as { "name": dataset, "values": [...] }.
  -o, --out <path>        Write JSON output to a file instead of stdout.
      --method <mode>     Query mode: auto | all | stream (default: auto).
      --pretty            Pretty-print JSON output.
  -h, --help              Show this message.
`;

export function parseArgs(argv: string[], io: Pick<IO, 'readFile'>): ParsedArgs {
  let dbPath: string | undefined;
  let sql: string | undefined;
  let queryFile: string | undefined;
  let tableName: string | undefined;
  let outPath: string | undefined;
  let datasetName: string | undefined;
  let pretty = false;
  let method: QueryMethod = 'auto';
  let help = false;

  const readValue = (flag: string, i: number) => {
    if (i + 1 >= argv.length) {
      throw new Error(`Missing value for ${flag}.`);
    }
    return argv[i + 1];
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === '-h' || arg === '--help') {
      help = true;
      continue;
    }

    if (arg === '--pretty') {
      pretty = true;
      continue;
    }

    if (arg === '--db' || arg === '-d') {
      dbPath = readValue(arg, i);
      i += 1;
      continue;
    }

    if (arg === '--sql' || arg === '-q') {
      sql = readValue(arg, i);
      i += 1;
      continue;
    }

    if (arg === '--query-file' || arg === '-f') {
      queryFile = readValue(arg, i);
      i += 1;
      continue;
    }

    if (arg === '--table' || arg === '-t' || arg === '--view' || arg === '-v') {
      tableName = readValue(arg, i);
      i += 1;
      continue;
    }

    if (arg === '--name' || arg === '-n') {
      datasetName = readValue(arg, i);
      i += 1;
      continue;
    }

    if (arg === '--out' || arg === '-o') {
      outPath = readValue(arg, i);
      i += 1;
      continue;
    }

    if (arg === '--method') {
      const next = readValue(arg, i) as QueryMethod;
      if (next !== 'auto' && next !== 'all' && next !== 'stream') {
        throw new Error(`Invalid --method value "${next}". Use auto, all, or stream.`);
      }
      method = next;
      i += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  if (help) {
    return {
      dbPath: '',
      sql: '',
      outPath,
      datasetName,
      pretty,
      method,
      help
    };
  }

  if (!dbPath) {
    throw new Error('Missing required --db <path>.');
  }

  const selectors = [typeof sql === 'string', typeof queryFile === 'string', typeof tableName === 'string']
    .filter(Boolean).length;
  if (selectors === 0) {
    throw new Error('Provide one of --table/--view, --sql, or --query-file.');
  }
  if (selectors > 1) {
    throw new Error('Use only one of --table/--view, --sql, or --query-file.');
  }

  if (queryFile) {
    sql = io.readFile(resolve(queryFile)).trim();
    if (!sql) {
      throw new Error(`Query file "${queryFile}" is empty.`);
    }
  }

  if (tableName) {
    sql = `SELECT * FROM ${quoteIdentifier(tableName)}`;
  }

  return {
    dbPath,
    sql: sql ?? '',
    outPath,
    datasetName,
    pretty,
    method,
    help
  };
}

export async function runCLI(argv: string[], io: IO = defaultIO): Promise<number> {
  let parsed: ParsedArgs;

  try {
    parsed = parseArgs(argv, io);
  } catch (err) {
    io.stderr(`${toErrorMessage(err)}\n\n${HELP_TEXT}`);
    return 1;
  }

  if (parsed.help) {
    io.stdout(HELP_TEXT);
    return 0;
  }

  const db = new DuckDB.Database(resolve(parsed.dbPath));
  const connection = db.connect();

  try {
    const rows = await runQueryRows(connection, parsed.sql, parsed.method);
    const payload = parsed.datasetName
      ? { name: parsed.datasetName, values: rows }
      : rows;

    const text = `${JSON.stringify(payload, null, parsed.pretty ? 2 : 0)}\n`;
    if (parsed.outPath) {
      io.writeFile(resolve(parsed.outPath), text);
    } else {
      io.stdout(text);
    }
    return 0;
  } catch (err) {
    io.stderr(`${toErrorMessage(err)}\n`);
    return 1;
  } finally {
    await closeConnection(connection);
    await closeDatabase(db);
  }
}

async function runQueryRows(
  connection: ConnectionWithAll,
  sql: string,
  method: QueryMethod
) {
  try {
    return await query(connection, sql, [], { method });
  } catch (err) {
    // Some duckdb-node builds lack to_arrow_ipc support used by arrowIPC* helpers.
    if (supportsConnectionAll(connection)) {
      return queryRowsWithAll(connection, sql);
    }
    throw err;
  }
}

const defaultIO: IO = {
  stdout: (text: string) => process.stdout.write(text),
  stderr: (text: string) => process.stderr.write(text),
  readFile: (path: string) => readFileSync(path, 'utf8'),
  writeFile: (path: string, text: string) => writeFileSync(path, text, 'utf8')
};

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function closeConnection(connection: { close?: (cb?: (err: unknown) => void) => void }) {
  return new Promise<void>((resolveClose) => {
    if (typeof connection?.close !== 'function') {
      resolveClose();
      return;
    }
    connection.close(() => resolveClose());
  });
}

function supportsConnectionAll(
  connection: ConnectionWithAll
): connection is ConnectionWithAll & {
  all: (sql: string, callback: (err: unknown, rows: Record<string, unknown>[]) => void) => void;
} {
  return typeof connection.all === 'function';
}

function queryRowsWithAll(
  connection: ConnectionWithAll & {
    all: (sql: string, callback: (err: unknown, rows: Record<string, unknown>[]) => void) => void;
  },
  sql: string
) {
  return new Promise<Record<string, unknown>[]>((resolve, reject) => {
    connection.all(sql, (err: unknown, rows: Record<string, unknown>[]) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(rows);
    });
  });
}

function closeDatabase(db: { close?: (cb?: (err: unknown) => void) => void }) {
  return new Promise<void>((resolveClose) => {
    if (typeof db?.close !== 'function') {
      resolveClose();
      return;
    }
    db.close(() => resolveClose());
  });
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

if (isMainModule()) {
  void runCLI(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

function isMainModule(): boolean {
  const thisFile = fileURLToPath(import.meta.url);
  const argvFile = process.argv[1] ? resolve(process.argv[1]) : '';
  return resolve(thisFile) === argvFile;
}

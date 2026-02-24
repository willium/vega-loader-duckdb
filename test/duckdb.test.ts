import { describe, expect, test } from 'bun:test';
import { tableFromIPC, tableFromArrays, tableToIPC } from '@uwdata/flechette';
import duckdb, { query, queryToIPC } from '../src/index.ts';

describe('vega-loader-duckdb', () => {
  test('DuckDB reader should read Arrow IPC data', () => {
    const bytes = generateIPCData(20);
    const table = tableFromIPC(bytes);
    const data = duckdb(bytes);
    const fields = [];
    for (const field in data[0] as object) fields.push(field);

    expect(data.length).toBe(table.numRows);
    expect(fields).toEqual(
      table.schema.fields.map(_ => _.name)
    );
  });

  test('DuckDB reader should accept pre-parsed Arrow tables', () => {
    const bytes = generateIPCData(20);
    const table = tableFromIPC(bytes);
    const data = duckdb(table);

    expect(data.length).toBe(table.numRows);
  });

  test('queryToIPC should use callback-based arrowIPCAll', async () => {
    const ipc = generateIPCData(5);
    const expectedSQL = 'SELECT * FROM t WHERE a = ?';

    const connection = {
      arrowIPCAll(sql: string, param: number, callback: (err: unknown, result: Uint8Array) => void) {
        expect(sql).toBe(expectedSQL);
        expect(param).toBe(7);
        callback(null, ipc);
      }
    };

    const result = await queryToIPC(connection, expectedSQL, [7], { method: 'all' });
    expect(result).toBe(ipc);
  });

  test('queryToIPC should use stream-based arrowIPCStream', async () => {
    const ipc = generateIPCData(5);
    const expectedSQL = 'SELECT * FROM stream_t';

    const connection = {
      async arrowIPCStream(sql: string) {
        expect(sql).toBe(expectedSQL);
        return {
          async toArray() {
            return ipc;
          }
        };
      }
    };

    const result = await queryToIPC(connection, expectedSQL, [], { method: 'stream' });
    expect(result).toBe(ipc);
  });

  test('query should return rows decoded from Arrow IPC', async () => {
    const bytes = generateIPCData(6);
    const expectedSQL = 'SELECT * FROM q';

    const connection = {
      arrowIPCAll(sql: string, callback: (err: unknown, result: Uint8Array) => void) {
        expect(sql).toBe(expectedSQL);
        callback(null, bytes);
      }
    };

    const rows = await query(connection, expectedSQL, [], { method: 'all' });
    expect(rows.length).toBe(6);
    expect('precipitation' in (rows[0] as object)).toBe(true);
    expect('date' in (rows[0] as object)).toBe(true);
  });
});

function generateIPCData(nrows) {
  const precipitation = Array.from(
    { length: nrows },
    () => Number((Math.random() * 20).toFixed(1))
  );

  const date = Array.from(
    { length: nrows },
    (_, i) => Date.now() - 1000 * 60 * 60 * 24 * i
  );

  return tableToIPC(tableFromArrays({ precipitation, date }));
}

import { tableFromIPC } from '@uwdata/flechette';

type Row = Record<string, unknown>;

export type QueryMethod = 'auto' | 'all' | 'stream';

export interface QueryOptions {
  method?: QueryMethod;
}

export interface ArrowTableLike {
  schema: { fields: unknown[] };
  toArray: () => Row[];
}

export type ArrowIPCData = ArrayBuffer | Uint8Array | Uint8Array[] | ArrowTableLike;
type DuckDBInput = ArrowIPCData | string;

type IPCStream = AsyncIterable<Uint8Array> & {
  toArray?: () => Promise<Uint8Array[]> | Uint8Array[];
};

export interface DuckDBConnectionLike {
  arrowIPCAll?: (
    sql: string,
    ...args: [...unknown[], (err: unknown, result: ArrayBuffer | Uint8Array | Uint8Array[]) => void]
  ) => void;
  arrowIPCStream?: (sql: string, ...params: unknown[]) => Promise<IPCStream> | IPCStream;
}

/**
 * Load DuckDB Arrow IPC results for use in Vega.
 * @param {ArrowIPCData} data Arrow IPC data as `ArrayBuffer`, `Uint8Array`, `Uint8Array[]`,
 *  or a pre-parsed Arrow table.
 * @returns {Row[]} Vega-friendly data rows.
 */
export default function duckdb(data: DuckDBInput): Row[] {
  if (typeof data === 'string') {
    throw new Error(
      'vega-loader-duckdb expects Arrow IPC bytes, not SQL text. ' +
      'Run your DuckDB query first (see query/queryToIPC helpers).'
    );
  }

  const table = isArrowTable(data) ? data : decodeIPC(data);
  return table.toArray();
}

/**
 * Execute a DuckDB query and return Arrow IPC chunks.
 * Works with duckdb-node connections or databases that expose
 * `arrowIPCAll` and/or `arrowIPCStream`.
 * @param {DuckDBConnectionLike} connection DuckDB connection-like object.
 * @param {string} sql SQL query text.
 * @param {unknown[]} [params=[]] Positional query parameters.
 * @param {QueryOptions} [options={}] Query mode.
 * @returns {Promise<Uint8Array[]>} Arrow IPC chunks.
 */
export async function queryToIPC(
  connection: DuckDBConnectionLike,
  sql: string,
  params: unknown[] = [],
  options: QueryOptions = {}
): Promise<ArrayBuffer | Uint8Array | Uint8Array[]> {
  const method = options.method || 'auto';

  if (method === 'all') {
    return callArrowIPCAll(connection, sql, params);
  }

  if (method === 'stream') {
    return callArrowIPCStream(connection, sql, params);
  }

  if (typeof connection?.arrowIPCStream === 'function') {
    return callArrowIPCStream(connection, sql, params);
  }

  if (typeof connection?.arrowIPCAll === 'function') {
    return callArrowIPCAll(connection, sql, params);
  }

  throw new Error('DuckDB connection must expose arrowIPCAll or arrowIPCStream.');
}

/**
 * Execute a DuckDB query and return row objects for Vega ingestion.
 * @param {DuckDBConnectionLike} connection DuckDB connection-like object.
 * @param {string} sql SQL query text.
 * @param {unknown[]} [params=[]] Positional query parameters.
 * @param {QueryOptions} [options={}] Query mode.
 * @returns {Promise<Row[]>} Vega-friendly data rows.
 */
export async function query(
  connection: DuckDBConnectionLike,
  sql: string,
  params: unknown[] = [],
  options: QueryOptions = {}
): Promise<Row[]> {
  const ipc = await queryToIPC(connection, sql, params, options);
  return duckdb(ipc as ArrowIPCData);
}

function isArrowTable(data: DuckDBInput): data is ArrowTableLike {
  return typeof data === 'object'
    && data !== null
    && 'schema' in data
    && 'toArray' in data
    && typeof data.toArray === 'function'
    && Array.isArray(data.schema.fields);
}

function decodeIPC(
  data: ArrayBuffer | Uint8Array | Uint8Array[],
  options = { useProxy: true }
): ArrowTableLike {
  return tableFromIPC(data, options);
}

function callArrowIPCAll(
  connection: DuckDBConnectionLike,
  sql: string,
  params: unknown[]
): Promise<ArrayBuffer | Uint8Array | Uint8Array[]> {
  const arrowIPCAll = connection?.arrowIPCAll;
  if (typeof arrowIPCAll !== 'function') {
    throw new Error('DuckDB connection does not support arrowIPCAll.');
  }

  return new Promise((resolve, reject) => {
    const callback = (
      err: unknown,
      result: ArrayBuffer | Uint8Array | Uint8Array[]
    ) => (err ? reject(err) : resolve(result));

    try {
      arrowIPCAll(sql, ...params, callback);
    } catch (err) {
      reject(err);
    }
  });
}

async function callArrowIPCStream(
  connection: DuckDBConnectionLike,
  sql: string,
  params: unknown[]
): Promise<Uint8Array[]> {
  if (typeof connection?.arrowIPCStream !== 'function') {
    throw new Error('DuckDB connection does not support arrowIPCStream.');
  }

  const stream = await connection.arrowIPCStream(sql, ...params);

  if (typeof stream?.toArray === 'function') {
    return stream.toArray();
  }

  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return chunks;
}

Object.assign(duckdb, { responseType: 'arrayBuffer' });

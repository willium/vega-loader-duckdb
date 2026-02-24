# vega-loader-duckdb

DuckDB data loading utilities for Vega.

This package follows the `vega-loader-arrow` format-reader pattern and focuses on DuckDB's Arrow IPC outputs. It provides:

- `duckdb(data)`: a Vega format reader for Arrow IPC bytes/tables
- `queryToIPC(...)`: async helper to run DuckDB `arrowIPCAll` / `arrowIPCStream`
- `query(...)`: async helper returning Vega-friendly row objects

## Why this shape?

Vega format readers are synchronous. DuckDB queries in Node are asynchronous. As a result, this package keeps the format reader (`duckdb`) synchronous and exposes separate async query helpers.

## Usage Instructions

### Register format reader with Vega

```js
import duckdb from 'vega-loader-duckdb';
import { formats } from 'vega-loader';

formats('duckdb', duckdb);
```

### Decode Arrow IPC already produced by DuckDB

```js
import duckdb from 'vega-loader-duckdb';

const rows = duckdb(ipcBytesOrChunks);
```

### Execute query with `duckdb-node` and decode results

```js
import DuckDB from 'duckdb';
import { query } from 'vega-loader-duckdb';

const db = new DuckDB.Database(':memory:');
const con = db.connect();

const rows = await query(con, 'SELECT * FROM range(0, 10) AS t(i)');
```

### Use in Vega specs

Because query execution is async, run the query first, then pass `values` (or use `view.change(...)`).

```js
const rows = await query(con, 'SELECT * FROM my_table');

const spec = {
  data: [{
    name: 'table',
    values: rows
  }]
};
```

## CLI

The package includes a CLI that runs DuckDB queries and emits JSON for Vega or Vega-Lite workflows.

### Install / run

With local install:

```bash
npx vega-loader-duckdb --help
```

Direct from source checkout:

```bash
bun run src/cli.ts --help
```

### Query a table or view

```bash
npx vega-loader-duckdb --db ./data.duckdb --table weather
```

This prints row JSON (`[...]`) to stdout. `--view` is an alias for `--table`.

### Query with SQL

```bash
npx vega-loader-duckdb --db ./data.duckdb --sql "SELECT city, avg(temp) AS t FROM weather GROUP BY city"
```

Or from a file:

```bash
npx vega-loader-duckdb --db ./data.duckdb --query-file ./query.sql
```

### Emit a Vega `data` object with `name`

```bash
npx vega-loader-duckdb --db ./data.duckdb --table weather --name weather_data --pretty
```

Output shape:

```json
{
  "name": "weather_data",
  "values": [
    { "city": "Chicago", "temp": 12.1 }
  ]
}
```

### Write to a file

```bash
npx vega-loader-duckdb --db ./data.duckdb --table weather --out ./weather.json
```

### Vega-Lite and Vega CLI flow (`vl2vg`, `vl2svg`, `vl2png`, ...)

For command-line rendering with `vl2*`/`vg2*`, pre-materialize data first:

```bash
npx vega-loader-duckdb --db ./data.duckdb --table weather --out ./weather.json
```

Then reference it in your spec via `data.url` or paste the rows into `data.values`, and run:

```bash
npx vl2svg spec.vl.json > spec.svg
```

This approach works for both Vega and Vega-Lite CLI tooling.

### Runtime loader vs CLI materialization

- Runtime loader path: use `format.type = "duckdb"` plus `formats('duckdb', duckdb)` in Vega runtime.
- CLI path: emits materialized rows JSON, so specs can use regular JSON input and do not require loader registration.

## API Reference

<a name="duckdb" href="#duckdb">#</a>
vega.format.<b>duckdb</b>(<i>data</i>)

Returns an array of row objects for Arrow IPC input. Input may be:

- `ArrayBuffer`
- `Uint8Array`
- `Uint8Array[]`
- a pre-parsed Arrow table (`schema.fields` + `toArray`)

`duckdb.responseType = 'arrayBuffer'` for URL loading compatibility.

<a name="queryToIPC" href="#queryToIPC">#</a>
<b>queryToIPC</b>(<i>connection</i>, <i>sql</i>, <i>params</i>, <i>options</i>)

Runs a DuckDB query using `arrowIPCStream` (preferred) or `arrowIPCAll` and returns IPC chunks.

<a name="query" href="#query">#</a>
<b>query</b>(<i>connection</i>, <i>sql</i>, <i>params</i>, <i>options</i>)

Runs a query and returns decoded row objects.

## CLI Reference

A man-page style CLI reference is available at `man/vega-loader-duckdb.1.md`.

## Making a release

To make a release, tag a new version with `npm version XXX` and push the tag.

## Demo server

A simple DuckDB + Vega demo is included in `examples/server-demo`:

1. `bun install`
2. `bun add -d duckdb` (optional, only needed for the demo server)
3. `bun run demo`
4. Open `http://localhost:8080`

The demo server:

- runs a DuckDB query in Node
- serializes query rows to Arrow IPC
- serves `/data.arrow`
- serves a Bun-bundled browser loader module at `/vega-loader-duckdb.js`
- renders in Vega using `format.type = "duckdb"`

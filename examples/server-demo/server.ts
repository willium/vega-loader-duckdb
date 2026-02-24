import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { tableFromArrays, tableToIPC } from '@uwdata/flechette';

const require = createRequire(import.meta.url);
const duckdb = loadDuckDB();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packageRoot = path.resolve(__dirname, '../..');
const demoRoot = __dirname;
const loaderModule = path.join(packageRoot, 'build/vega-loader-duckdb.js');

const db = new duckdb.Database(':memory:');

await run(`
  CREATE TABLE weather AS
  SELECT * FROM (
    VALUES
      ('2026-01-01', 3.2),
      ('2026-01-02', 1.1),
      ('2026-01-03', 5.3),
      ('2026-01-04', 4.9),
      ('2026-01-05', 6.1),
      ('2026-01-06', 2.8),
      ('2026-01-07', 3.6)
  ) AS t(date, precipitation);
`);

const port = Number(process.env.PORT || 8080);
Bun.serve({
  port,
  async fetch(request) {
    try {
      const url = new URL(request.url);

      if (url.pathname === '/' || url.pathname === '/index.html') {
        const html = Bun.file(path.join(demoRoot, 'index.html'));
        return respond(200, 'text/html; charset=utf-8', html);
      }

      if (url.pathname === '/vega-loader-duckdb.js') {
        const js = Bun.file(loaderModule);
        return respond(200, 'application/javascript; charset=utf-8', js);
      }

      if (url.pathname === '/data.arrow') {
        const rows = await all('SELECT * FROM weather ORDER BY date');
        const ipc = rowsToIPC(rows);
        return respond(200, 'application/vnd.apache.arrow.stream', ipc);
      }

      return respond(404, 'text/plain; charset=utf-8', 'Not found');
    } catch (err) {
      const message = err instanceof Error ? err.stack || err.message : String(err);
      return respond(500, 'text/plain; charset=utf-8', message);
    }
  }
});
process.stdout.write(`Demo server running at http://localhost:${port}\n`);

function run(sql) {
  return new Promise((resolve, reject) => {
    db.run(sql, err => (err ? reject(err) : resolve(undefined)));
  });
}

function all(sql) {
  return new Promise((resolve, reject) => {
    db.all(sql, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}

function rowsToIPC(rows) {
  if (!rows.length) {
    return tableToIPC(tableFromArrays({}));
  }

  const fields = Object.keys(rows[0]);
  const columns = Object.fromEntries(
    fields.map(field => [field, rows.map(row => row[field])])
  );

  return tableToIPC(tableFromArrays(columns));
}

function respond(status, contentType, body) {
  return new Response(body, {
    status,
    headers: {
      'content-type': contentType,
      'cache-control': 'no-store'
    }
  });
}

function loadDuckDB() {
  try {
    return require('duckdb');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Demo requires the optional duckdb package. Run: bun add -d duckdb\n${message}`
    );
  }
}

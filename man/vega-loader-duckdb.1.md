# vega-loader-duckdb(1)

## NAME

`vega-loader-duckdb` - run DuckDB queries and emit Vega/Vega-Lite friendly JSON.

## SYNOPSIS

```text
vega-loader-duckdb --db <file.duckdb> (--table <name> | --view <name> | --sql <query> | --query-file <file.sql>) [options]
```

## DESCRIPTION

`vega-loader-duckdb` executes a DuckDB query and writes JSON output.

Default output is an array of rows:

```json
[{"field":"value"}]
```

With `--name`, output is a Vega `data` entry object:

```json
{"name":"dataset","values":[{"field":"value"}]}
```

## OPTIONS

- `-d, --db <path>`: DuckDB database file path. Required.
- `-t, --table <name>`: Table name to query; expands to `SELECT * FROM "<name>"`.
- `-v, --view <name>`: View name alias for `--table`.
- `-q, --sql <query>`: SQL query text.
- `-f, --query-file <path>`: Path to file containing SQL query text.
- `-n, --name <dataset>`: Wrap result as `{ "name": dataset, "values": rows }`.
- `-o, --out <path>`: Write JSON output to a file.
- `--method <auto|all|stream>`: Select query method (`auto` default).
- `--pretty`: Pretty-print JSON.
- `-h, --help`: Show usage information.

Exactly one of `--table`, `--view`, `--sql`, or `--query-file` must be provided.

## EXAMPLES

Query a view and write rows to stdout:

```bash
npx vega-loader-duckdb --db ./data.duckdb --view monthly_weather
```

Query SQL from file and write named dataset JSON:

```bash
npx vega-loader-duckdb --db ./data.duckdb --query-file ./query.sql --name weather --out ./weather.json --pretty
```

Use with Vega-Lite CLI (`vl2svg`):

```bash
npx vega-loader-duckdb --db ./data.duckdb --table weather --out ./weather.json
npx vl2svg spec.vl.json > spec.svg
```

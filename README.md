<p align="center"><img src="docs/banner.svg" alt="Tensora: know the pull of every string" width="100%"></p>

**Tensora** calculates and compares string tension for electric guitars with 6, 7 or 8 strings. It works offline, in English, Spanish and Portuguese.

## What it does

- **Real sets.** Start from 173 sets by Ernie Ball, D'Addario and Elixir.
- **Your setup.** Change gauges, tuning, scale length, multiscale layout and A4 reference.
- **Mix and extend.** Combine two sets, or add single strings to turn a 6-string set into a 7 or 8.
- **Compare.** Save up to six setups and see the difference string by string, in pounds or kilograms-force.
- **Share.** Export a setup as JSON and import it again later.

## How it calculates

`T = μ (2 L f)²`, where μ is the string's linear density, L its scale length and f its frequency.

Tensora uses the density you enter or the manufacturer's published figures when it has them. Otherwise it estimates from the gauge, and labels the result as an estimate.

## Open it

There is nothing to install. Open `index.html` in a browser.

## Development

```sh
node tests/run.cjs          # run the checks
node tools/embed-data.mjs   # rebuild the catalog after editing data/
```

The [reference](docs/REFERENCE.md) covers data sources, the project layout and publishing.

## More tools

Tensora belongs to a family of tools for musicians, together with [Pulsora](https://github.com/betray32/pulsora) for practice and [Fretlog](https://github.com/betray32/fretlog-web) for guitar setups.

Tensora is not affiliated with Ernie Ball, D'Addario or Elixir. Catalog data comes from public sources and may contain errors.

## License

Released under the [MIT License](LICENSE).

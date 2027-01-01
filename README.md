# Flagmaps · Atlas de Banderas

Mapa interactivo para pintar países con su bandera y explorar estadísticas
(superficie, población, densidad). Render SVG generado desde datos crudos de
Natural Earth con d3-geo; sin frameworks.

## Uso

```sh
npm install
npm run dev        # desarrollo
npm run build      # producción (dist/)
```

Los scripts de datos usan dependencias pesadas (mapshaper, sharp) con su propio
`scripts/package.json`, para que el CI no las instale. Antes del primer `build:*`:

```sh
npm --prefix scripts install
```

## Pipeline de datos

Los datos generados viven en `public/` y se regeneran con:

| Script | Genera | Fuente |
|---|---|---|
| `npm run build:maps` | `public/data/<mapa>.json` (TopoJSON) | Natural Earth 50m (caché en `data/cache/`) |
| `npm run build:flags` | `public/flags/*.svg` | flagcdn.com |
| `npm run build:flags:thumb` | `public/flags/thumb/*.webp` (320px, para el tooltip) | `public/flags/*.svg` (sharp) |
| `npm run build:stats` | `public/data/stats.json` | Banco Mundial (`SP.POP.TOTL`, `AG.SRF.TOTL.K2`); respaldo Natural Earth para territorios sin dato (Taiwán, Sáhara Occidental…) |

Añadir un mapa = una entrada en `data/maps.config.json` + `npm run build:maps`.

## Módulos (`src/`)

- `geo.ts` — TopoJSON → SVG con d3-geo; una pieza (`<path>`) por polígono.
- `flags.ts` — relleno con banderas; las piezas cercanas se agrupan en
  clústeres que comparten una bandera continua (archipiélagos), los territorios
  lejanos (Canarias, Alaska…) reciben bandera propia.
- `stats.ts` — carga y formato de estadísticas por país (con año/fuente del dato).
- `choropleth.ts` — coloreado por métrica (7 clases por cuantiles) + leyenda.
- `ranking.ts` — lista de países ordenada por la métrica activa (clic = localizar).
- `compare.ts` — tira horizontal de siluetas escaladas por √valor (comparación visual).
- `zoompan.ts` — zoom con rueda y pinza, paneo y foco a un bbox; encuadra el mapa a la forma
  de la pantalla y no deja perderlo al arrastrar.
- `pick.ts` — en táctil, país más cercano al toque.
- `exporter.ts` — export SVG/PNG en versión clara para impresión; los modos de datos llevan leyenda.
- `state.ts` — persistencia en localStorage de la selección y de la última vista.
- `main.ts` — orquestación de la UI y los modos de vista.

## Notas

- Los modos de datos no tocan los rellenos de bandera: el choropleth colorea el
  `<g>` del país y el CSS de `.data-mode` fuerza la herencia en las piezas.
- El export respeta el modo activo (banderas o choropleth).

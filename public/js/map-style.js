// Customize Geoapify's OSM Bright vector style. These are physical transport
// features from OpenStreetMap, not a timetable or a calculated transit route.
export function transitStyle(original) {
  const style = structuredClone(original);
  style.name = "elsewhere · Roads and transit";
  style.layers = style.layers.filter(
    (layer) => !layer.id.startsWith("elsewhere-"),
  );
  for (const layer of style.layers) {
    const id = layer.id;
    layer.paint ||= {};
    layer.layout ||= {};
    const paint = layer.paint;
    if (layer.type === "background") paint["background-color"] = "#f8f9fa";
    if (layer.type === "symbol" && layer.layout["text-field"]) {
      paint["text-color"] = "#5f6368";
      paint["text-halo-color"] = "#ffffff";
      paint["text-halo-width"] = 1.4;
    }
    if (
      id === "water-pattern" ||
      id === "park-outline" ||
      id === "building-top"
    )
      layer.layout.visibility = "none";
    if (layer.type === "fill") {
      if (layer["source-layer"] === "water") paint["fill-color"] = "#b6d8f1";
      else if (/park|grass|wood|cemetery/.test(id)) {
        paint["fill-color"] = "#d9ead3";
        paint["fill-opacity"] = 0.85;
      } else if (id === "building") paint["fill-color"] = "#e8eaed";
      else if (/residential|commercial|industrial|railway/.test(id))
        paint["fill-color"] = "#f1f3f4";
      else if (/hospital/.test(id)) paint["fill-color"] = "#fce8e6";
      else if (/school/.test(id)) paint["fill-color"] = "#f3eee6";
    }
    if (layer.type === "line") {
      if (layer["source-layer"] === "waterway") paint["line-color"] = "#b6d8f1";
      if (layer["source-layer"] === "boundary") paint["line-color"] = "#bdc1c6";
      if (/railway/.test(id)) layer.layout.visibility = "none";
      else if (/ferry/.test(id)) paint["line-color"] = "#429ad1";
      else if (layer["source-layer"] === "transportation")
        paint["line-color"] = /casing/.test(id)
          ? /motorway|trunk|primary/.test(id)
            ? "#e9c76b"
            : "#dadce0"
          : /motorway|trunk/.test(id)
            ? "#f8d87a"
            : /primary|secondary|tertiary/.test(id)
              ? "#fff4cf"
              : /path/.test(id)
                ? "#c4c9ce"
                : "#ffffff";
    }
    if (/^poi-level/.test(id)) {
      layer.minzoom = Math.max(layer.minzoom || 0, 16);
      paint["text-color"] = "#80868b";
    }
    if (id === "poi-railway") layer.layout.visibility = "none";
    if (/airport-label/.test(id)) paint["text-color"] = "#1a73e8";
  }
  const source = style.layers.find(
    (layer) => layer["source-layer"] === "transportation",
  )?.source;
  if (!source) return style;
  const rail = ["in", ["get", "class"], ["literal", ["rail", "transit"]]];
  const metro = [
    "all",
    rail,
    [
      "in",
      ["get", "subclass"],
      ["literal", ["subway", "light_rail", "tram", "monorail"]],
    ],
  ];
  const transport = [
    {
      id: "elsewhere-rail-casing",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 9,
      filter: rail,
      paint: {
        "line-color": "#ffffff",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          1.5,
          14,
          3.8,
          18,
          7,
        ],
      },
    },
    {
      id: "elsewhere-rail",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 9,
      filter: rail,
      paint: {
        "line-color": "#7891b4",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          0.8,
          14,
          2,
          18,
          4,
        ],
      },
    },
    {
      id: "elsewhere-metro",
      type: "line",
      source,
      "source-layer": "transportation",
      minzoom: 11,
      filter: metro,
      paint: {
        "line-color": "#4285f4",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          11,
          1.3,
          14,
          2.4,
          18,
          4.2,
        ],
      },
    },
  ];
  const firstLabel = style.layers.findIndex((layer) => layer.type === "symbol");
  style.layers.splice(
    firstLabel < 0 ? style.layers.length : firstLabel,
    0,
    ...transport,
  );
  const station = [
    "all",
    ["==", ["geometry-type"], "Point"],
    [
      "any",
      [
        "in",
        ["get", "class"],
        ["literal", ["railway", "bus", "ferry_terminal"]],
      ],
      [
        "in",
        ["get", "subclass"],
        [
          "literal",
          [
            "station",
            "halt",
            "tram_stop",
            "subway_entrance",
            "bus_station",
            "bus_stop",
            "ferry_terminal",
          ],
        ],
      ],
    ],
  ];
  const poiSource = style.layers.find(
    (layer) => layer["source-layer"] === "poi",
  )?.source;
  if (poiSource)
    style.layers.push(
      {
        id: "elsewhere-transit-stations",
        type: "circle",
        source: poiSource,
        "source-layer": "poi",
        minzoom: 12,
        filter: station,
        paint: {
          "circle-color": "#1a73e8",
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.4,
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            12,
            2.8,
            16,
            4.3,
          ],
        },
      },
      {
        id: "elsewhere-transit-labels",
        type: "symbol",
        source: poiSource,
        "source-layer": "poi",
        minzoom: 12,
        filter: station,
        layout: {
          "text-field": [
            "coalesce",
            ["get", "name:en"],
            ["get", "name:latin"],
            ["get", "name"],
          ],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 16, 13],
          "text-anchor": "left",
          "text-offset": [0.7, 0],
          "text-max-width": 9,
          "text-padding": 3,
          "symbol-sort-key": ["coalesce", ["get", "rank"], 100],
        },
        paint: {
          "text-color": "#1967d2",
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.8,
        },
      },
    );
  return style;
}

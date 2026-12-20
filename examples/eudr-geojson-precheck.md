# EUDR GeoJSON precheck examples

These are synthetic geometry fixtures, not farm boundaries or due-diligence data. Do not submit them to an authority. Save one block as a .geojson file and open it in the [free browser precheck](https://tryouraitools.com/tools/eu-eudr-geojson-validator/). Both examples were checked in the live browser and the repository validator.

## Closed polygon

The browser reported 1/1 clean. The repository validator also passed the example.

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {
        "ProducerName": "Synthetic Example",
        "ProducerCountry": "DE",
        "ProductionPlace": "DEMO-ONLY",
        "Commodity": "Coffee",
        "Area": 0.78
      },
      "geometry": {
        "type": "Polygon",
        "coordinates": [
          [
            [
              10.123456,
              51.123456
            ],
            [
              10.124456,
              51.123456
            ],
            [
              10.124456,
              51.124456
            ],
            [
              10.123456,
              51.124456
            ],
            [
              10.123456,
              51.123456
            ]
          ]
        ]
      }
    }
  ]
}
```

## Self-crossing polygon

The browser reported a self-intersection blocker. The repository validator also rejected the example.

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {
        "ProducerName": "Synthetic Example",
        "ProducerCountry": "DE",
        "ProductionPlace": "DEMO-ONLY",
        "Commodity": "Coffee",
        "Area": 1
      },
      "geometry": {
        "type": "Polygon",
        "coordinates": [
          [
            [
              10.12,
              51.12
            ],
            [
              10.13,
              51.13
            ],
            [
              10.13,
              51.12
            ],
            [
              10.12,
              51.13
            ],
            [
              10.12,
              51.12
            ]
          ]
        ]
      }
    }
  ]
}
```

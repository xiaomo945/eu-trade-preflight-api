# EUDR GeoJSON precheck examples

These are synthetic geometry fixtures, not farm boundaries or due-diligence data. Do not submit them to an authority. Save one block as a .geojson file and open it in the [free browser precheck](https://tryouraitools.com/tools/eu-eudr-geojson-validator/). The outputs below were verified in the repository validator; browser output may use different labels.

## Closed polygon

The local validator reported a pass for this example.

```json
{
  "type": "Feature",
  "properties": {
    "sample": "synthetic-test-only"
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
```

## Self-crossing polygon

The local validator rejected this example, reporting self-intersection, zero area and coordinate precision findings.

```json
{
  "type": "Feature",
  "properties": {
    "sample": "synthetic-test-only"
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
```

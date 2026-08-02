# Nestlescanner
Scans products for nestle affiliation
# Nestlé Scan

A responsive green nature-themed static website for scanning supermarket barcodes in Europe and checking whether a product is Nestlé-owned, co-owned, affiliated, or independent, plus vegan/vegetarian status.

## Features

- Camera barcode scanning using the browser `BarcodeDetector` API with ZXing fallback support
- External product lookup via Open Food Facts when a barcode is not in the built-in dataset
- Manual barcode lookup fallback
- Responsive layout for phones and PCs
- Custom product dataset in `main.js`

## How to use

1. Open `index.html` in a modern browser.
2. Click **Start Camera** and allow camera access.
3. Hold the barcode inside the camera view.
4. Or paste a barcode into the manual input and click **Lookup**.

## Extend the product database

Edit `main.js` and add more barcode entries inside the `productDatabase` object. Each record should include:

- `name`
- `brand`
- `ownership`
- `diet`
- `note`

## Notes

- Camera scanning works best with modern mobile browsers and secure contexts. If you open the page from `file://`, use a local server instead.
- If your browser does not support the `BarcodeDetector` API, the site uses a ZXing fallback library for wider camera support.
- The site first checks the built-in dataset and then queries Open Food Facts for more product coverage.
- Ownership information is inferred from Open Food Facts brand data and an external Nestlé brand list.
- Diet status is classified using Open Food Facts diet and ingredient tags where available.

# Nomi US sample catalog

This snapshot contains historical prices in US cents. Never use it as a live quote, stock check or authorization to charge a customer. No retailer integration is implied.

From the nomi directory, run `psql -X -h 127.0.0.1 -d local_db -f scripts/import-us-catalog.sql` as the products table owner. Back up the database first. Requires PostgreSQL with pg_trgm and Nomi's products table. The importer adds catalog_active, deactivates rows outside the import, preserves historical IDs, and maintains nomi_us_skus for source dates, URLs and aisle information. Existing prices are preserved on reimport. The product search code must accompany the catalog. To restore visibility of non-US-catalog records and hide imported SKUs, run `psql -X -h 127.0.0.1 -d local_db -f scripts/restore-original-catalog.sql`. This does not remove new cart lines.

For a fresh extract download these three Kaggle snapshots (listed as CC0) into one directory with the filenames shown. Run `python3 scripts/build-us-catalog.py DIRECTORY`. Check counts and review changes before updating the importer's expected row count.

- [Walmart Grocery Product Dataset](https://www.kaggle.com/datasets/polartech/walmart-grocery-product-dataset) as b.zip. September 2022, one price per ZIP, lower median across ZIPs. Current price preferred over retail.
- [Walmart Product Details 2020](https://www.kaggle.com/datasets/promptcloud/walmart-product-details-2020) as walmart-product-details-2020.zip.
- [Walmart Product Data 2019](https://www.kaggle.com/datasets/promptcloud/walmart-product-data-2019) as walmart-product-data-2019.zip.

For older listings, sale price is preferred over list. The most recent dataset wins per SKU. Normalized product names, brands and packs are deduplicated. Older listings include marketplace and bulk packs. Category, pack extraction, keyword generation and alcohol exclusion are heuristic. Some source titles and prices can be wrong or obsolete. Review before commercial use.

The CSV uses JSON arrays for keywords. Empty photo fields mean no matched product photo. The importer fills these with Nomi's authenticated SVG illustration URLs for the generated IDs. External URLs are matched by exact SKU against product-photos.json. Neither product nor photo URLs are guaranteed to remain live.

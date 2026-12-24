# Device catalog

OmniCast reads the Android model and manufacturer from authorized ADB connections. The catalog matches exact model strings and explicitly listed aliases. A photo selected by the user takes priority. OmniCast includes four model photographs for offline use. For other identified models it fetches a licensed image from the free Wikimedia Commons API and caches it with the photographer, source and licence. The search uses the retail model name and brand. It checks the file name, subject categories and embedded camera metadata before accepting an online photo. Where the catalog lists a photograph on the maker's own product page and Commons has none, that page is used and the image is cached without a credit, because a maker's product image has no photographer or licence for the app to name. Some models have no qualifying photograph. Their mirrors use the OmniCast icon. **View model on PhoneDB** opens the public device search for the model code. PhoneDB offers its database API through a separate [licensing programme](https://phonedb.net/index.php?m=device&s=database_license).

| Device | Manufacturer source |
| --- | --- |
| Sharp AQUOS R7 A202SH and SH-52C | [SoftBank model](https://jp.sharp/products/aquos-r7/s/) and [docomo model](https://jp.sharp/products/aquos-r7/d/) |
| Galaxy A20s SM-A207F | [Samsung model page](https://www.samsung.com/es/business/smartphones/galaxy-a/galaxy-a20s-sm-a207fzkdeub/) |
| Galaxy S24 and Galaxy S24 Ultra | [Galaxy S24](https://www.samsung.com/ca/business/smartphones/galaxy-s/galaxy-s24-onyx-black-256gb-sm-s921wzkexac/buy/) and [Galaxy S24 Ultra](https://www.samsung.com/ca/smartphones/galaxy-s24-ultra/buy/) |
| Google Pixel 8, 9a, and 10 | [Pixel 8](https://store.google.com/product/pixel_8_specs?hl=en-US), [Pixel 9a](https://store.google.com/gb/product/pixel_9a_specs?hl=en-GB), and [Pixel 10](https://store.google.com/product/pixel_10_specs?hl=en-US) |
| OnePlus 12 and OnePlus 13 | [OnePlus 12](https://www.oneplus.com/global/12/specs) and [OnePlus 13](https://www.oneplus.com/global/13/specs) |

A model photograph can show a different colour from the connected device. Brand marks identify the connected hardware. The Sharp wordmark is sourced from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Logo_of_the_Sharp_Corporation.svg). Additional logos are derived from [Simple Icons 16.38.0](https://github.com/simple-icons/simple-icons/tree/16.38.0), with its CC0 dedication included alongside the images. Manufacturer marks and product images remain subject to their respective rights.

When adding a device to the catalog, verify the model code and product image against a manufacturer source. Avoid shared names that also identify a different physical handset.

## Exporting the catalogue

**Settings → Phone model catalogue → Export the catalogue** writes the whole table of models as a CSV. It is the same table the app reads, in the order the catalogue gives it.

The file begins with lines that begin with a `#`, so a spreadsheet reads the file as a table and a person reads the head and knows at once what the file is:

```
# OmniCast — the catalogue of phone models
# Made by OmniCast Studio 2.1.4 on 2026-12-12
# It holds 55026 models.
# The models are the ones the Google Play catalogue lists:
# https://storage.googleapis.com/play_public/supported_devices.csv
```

The columns are **Brand**, **Model**, **Device** (the code the phone answers to) and **Marketing name** (the name a person recognises). The marketing name is left out when it says the same as the model.

The export is of the catalogue and of nothing else. It carries no serial number, no IMEI, no MAC address, no path and no session id, so it can be shared freely.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  godprisProductUrl,
  godprisSearchUrl,
  parseGodprisProductDetail,
  parseGodprisSearchResults,
} from "../src/godpris-parse.js";
import { registerTools } from "../src/tools/index.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), "utf8");
const productLd = `<script type="application/ld+json">${JSON.stringify({ "@type": "Product", name: "Test product" })}</script>`;
const row = (attrs, availability = "") =>
  `<div data-price-row ${attrs}><div class="price-extra price-extra--default"><div class="availability">${availability}</div></div></div>`;
const detail = (rows) => `${productLd}<div data-price-panel="prices">${rows.join("")}</div>`;

test("saved Godpris search reads totals, brands, prices and single-shop IDs", () => {
  const { total_results, results } = parseGodprisSearchResults(fixture("godpris-search"));
  assert.equal(total_results, 2132);
  assert.equal(results.length, 32);
  assert.deepEqual(results[0], {
    id: "913897",
    name: "Raspberry Pi 5 Model B (4gb)",
    brand: "Raspberry Pi",
    url: "https://godpris.no/produkt/913897",
    lowest_price: { amount: 1490, currency: "NOK" },
    image: "https://godpris.no/images/dynamic/2158436/1.jpeg?p=lg&s=35058561ee17fbbfb9e7fe62b7f83832",
  });
  assert.equal(results[1].brand, null);
  assert.ok(results.some((r) => r.id === "si_39815519"));
});

test("saved Godpris offers retain stock, merchant and purchase link", () => {
  const product = parseGodprisProductDetail(fixture("godpris-product"));
  assert.equal(product.name, "Raspberry Pi 5 Model B (4gb)");
  assert.equal(product.brand, "Raspberry Pi");
  assert.equal(product.category, "Ettkortsdatamaskin");
  assert.equal(product.gtin, "5056561803319");
  const { offers } = product;
  assert.equal(offers.length, 8);
  assert.equal(product.offer_count, 8);
  assert.equal(offers[0].merchant, "POWER");
  assert.deepEqual(offers[0].price, { amount: 1099, currency: "NOK" });
  assert.equal(offers[0].stock_status, "OUT_OF_STOCK");
  assert.match(offers[0].url, /^https:\/\/godpris\.no\/api\/services\/click\?/);
  const netonnet = offers.find((o) => o.merchant === "Netonnet");
  assert.equal(netonnet.stock_status, "IN_STOCK");
  assert.equal(netonnet.availability, "På lager");
  assert.equal(netonnet.business_only, false);
  assert.equal(offers.find((o) => o.merchant === "Komplett").stock_status, "BACKORDER");
  assert.equal(offers.find((o) => o.merchant === "Dustin").business_only, true);
});

test("saved single-shop Godpris pages fall back to the page heading", () => {
  const product = parseGodprisProductDetail(fixture("godpris-product-single-shop"));
  assert.equal(product.brand, "Raspberry Pi");
  assert.equal(product.category, null);
  assert.equal(product.offers.length, 1);
  assert.equal(product.offers[0].merchant, "Multicom");
  assert.equal(product.offers[0].stock_status, "OUT_OF_STOCK");
});

test("Godpris offer prices and stock stay unknown when missing or invalid; duplicates are dropped", () => {
  const { offers } = parseGodprisProductDetail(
    detail([
      row('data-price="20" data-shop="B" data-shop-item-id="2"', "Noe nytt"),
      row('data-price="garbage" data-shop="C" data-shop-item-id="3"'),
      row('data-price="0" data-shop="A" data-shop-item-id="1"', "På lager"),
      row('data-price="0" data-shop="A" data-shop-item-id="1"', "På lager"),
    ]),
  );
  assert.deepEqual(
    offers.map((o) => o.merchant),
    ["A", "B", "C"],
  );
  assert.deepEqual(offers[0].price, { amount: 0, currency: "NOK" });
  assert.equal(offers[1].stock_status, null);
  assert.equal(offers[1].availability, "Noe nytt");
  assert.equal(offers[2].price, null);
  assert.equal(offers[2].availability, null);
});

test("Godpris accepts recognised empty results but rejects absent or malformed payloads", () => {
  assert.deepEqual(parseGodprisSearchResults(fixture("godpris-search-empty")), { total_results: 0, results: [] });
  for (const html of ["<html>Access denied</html>", '<main class="search-page"></main>']) {
    assert.throws(() => parseGodprisSearchResults(html), /parse/i);
  }
  assert.throws(() => parseGodprisProductDetail("<html>Access denied</html>"), /parse/i);
  assert.throws(() => parseGodprisProductDetail(productLd), /parse/i);
  assert.deepEqual(parseGodprisProductDetail(detail([])).offers, []);
});

test("Godpris URLs accept product IDs and only godpris.no product links", () => {
  assert.equal(godprisSearchUrl("raspberry pi 5"), "https://godpris.no/sok?q=raspberry+pi+5");
  assert.equal(godprisSearchUrl("x", 3), "https://godpris.no/sok?q=x&o=64");
  assert.equal(godprisProductUrl("913897"), "https://godpris.no/produkt/913897");
  assert.equal(godprisProductUrl("si_39815519"), "https://godpris.no/produkt/si_39815519");
  assert.equal(godprisProductUrl("https://www.godpris.no/produkt/913897/"), "https://godpris.no/produkt/913897");
  for (const bad of ["https://example.com/produkt/1", "https://godpris.no/kategori/523", "../etc", "abc"]) {
    assert.throws(() => godprisProductUrl(bad), /Godpris product/);
  }
});

test("search_godpris separates total matches from returned entries", async (t) => {
  const tools = new Map();
  registerTools({ registerTool: (name, _config, handler) => tools.set(name, handler) });
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(String(url));
    return new Response(fixture("godpris-search"));
  });
  const result = await tools.get("search_godpris")({ query: "raspberry pi 5", page: 2 });
  assert.ok(!result.isError);
  const data = JSON.parse(result.content[0].text);
  assert.deepEqual(urls, ["https://godpris.no/sok?q=raspberry+pi+5&o=32"]);
  assert.equal(data.total_results, 2132);
  assert.equal(data.page, 2);
  assert.equal(data.total_pages, 67);
  assert.equal(data.results_on_page, 32);
  assert.equal(data.results_on_page, data.results.length);
});

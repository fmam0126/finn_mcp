import * as cheerio from "cheerio";

export const GODPRIS_BASE = "https://godpris.no";
export const GODPRIS_PAGE_SIZE = 32;

export function godprisSearchUrl(query, page = 1) {
  const url = new URL("/sok", GODPRIS_BASE);
  url.searchParams.set("q", query);
  if (page > 1) url.searchParams.set("o", String((page - 1) * GODPRIS_PAGE_SIZE));
  return url.href;
}

// Product IDs are numeric, or si_<number> for single-shop items.
const PRODUCT_ID = /^(?:si_)?\d+$/;

// Accepts a product ID or a godpris.no product URL and returns the canonical product URL.
export function godprisProductUrl(value) {
  const input = String(value).trim();
  if (PRODUCT_ID.test(input)) return `${GODPRIS_BASE}/produkt/${input}`;
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Expected a Godpris product ID or URL, e.g. https://godpris.no/produkt/913897");
  }
  const id = url.pathname.match(/^\/produkt\/([^/]+)\/?$/)?.[1] ?? "";
  if (!["godpris.no", "www.godpris.no"].includes(url.hostname) || !PRODUCT_ID.test(id)) {
    throw new Error("Expected a Godpris product URL, e.g. https://godpris.no/produkt/913897");
  }
  return `${GODPRIS_BASE}/produkt/${id}`;
}

export function parseGodprisSearchResults(html) {
  const $ = cheerio.load(html);
  const main = $("main.search-page");
  if (main.length === 0) {
    throw new Error("Cannot parse Godpris search: expected search page is missing");
  }
  if (main.find(".zero-hits").length > 0) {
    return { total_results: 0, results: [] };
  }

  const totalText = main.find(".search-count").first().text();
  const totalMatch = totalText.replace(/\s/g, "").match(/^(\d+)produkt/);
  const cards = main.find(".search-item");
  if (!totalMatch && cards.length === 0) {
    throw new Error("Cannot parse Godpris search: expected results are missing or malformed");
  }

  const results = cards.toArray().map((card) => {
    const item = $(card);
    const link = item.find("h3 a[href]").first();
    const url = absoluteUrl(link.attr("href"));
    const id = url?.match(/\/produkt\/([^/?#]+)$/)?.[1] ?? "";
    if (!PRODUCT_ID.test(id)) throw new Error("Cannot parse Godpris search: malformed product card");
    const image = item.find("img.search-item-image").attr("src");
    return {
      id,
      name: cleanText(link.text()) || link.attr("title") || null,
      brand: cleanText(item.find(".product-info .font-semibold").first().text()) || null,
      url,
      lowest_price: parseNok(item.find(".price-label").first().text()),
      image: image ? absoluteUrl(image) : null,
    };
  });

  return { total_results: totalMatch ? Number(totalMatch[1]) : null, results };
}

export function parseGodprisProductDetail(html) {
  const $ = cheerio.load(html);
  const jsonLd = $('script[type="application/ld+json"]')
    .toArray()
    .flatMap((el) => {
      try {
        return [JSON.parse($(el).text())];
      } catch {
        return [];
      }
    });
  // Grouped products carry schema.org Product data; single-shop items (si_ IDs) only have the page heading.
  const ldProduct = jsonLd.find((d) => d?.["@type"] === "Product");
  const heading = $("h1.title").first();
  const headingBrand = cleanText(heading.find(".block").first().text());
  const headingName = cleanText(heading.text());
  const ldBrand = typeof ldProduct?.brand === "string" ? ldProduct.brand : ldProduct?.brand?.name;
  const product =
    typeof ldProduct?.name === "string" && ldProduct.name.trim()
      ? { ...ldProduct, brand: ldBrand }
      : headingName
        ? { name: headingName, brand: headingBrand }
        : null;
  if (!product) {
    throw new Error("Cannot parse Godpris product: expected product data is missing or malformed");
  }

  const panel = $('[data-price-panel="prices"]').length
    ? $('[data-price-panel="prices"]')
    : $('section[aria-labelledby="prices-heading"] .pricelist');
  if (panel.length === 0) {
    throw new Error("Cannot parse Godpris product: expected price list is missing");
  }

  const seen = new Set();
  const offers = panel
    .find("[data-price-row]")
    .toArray()
    .map((el) => $(el))
    .filter((row) => {
      const key = row.attr("data-shop-item-id");
      if (!key) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((row) => {
      const availability = cleanText(row.find(".price-extra--default .availability").first().text()) || null;
      const amount = Number(row.attr("data-price"));
      return {
        merchant: row.attr("data-shop") || cleanText(row.find(".shop-title").first().text()) || null,
        name: row.find(".item-title").first().attr("title") || null,
        url: absoluteUrl(row.find("a.shop-button").attr("href") ?? row.find("a[data-click-url]").attr("href")),
        price: row.attr("data-price") && Number.isFinite(amount) && amount >= 0 ? { amount, currency: "NOK" } : null,
        stock_status: stockStatus(availability, row.is("[data-out-of-stock]")),
        availability,
        business_only: /kun til bedrift/i.test(row.find(".price-extra--default").text()),
      };
    })
    .sort((a, b) => {
      if (!a.price) return b.price ? 1 : 0;
      if (!b.price) return -1;
      return a.price.amount - b.price.amount;
    });

  const breadcrumb = jsonLd.find((d) => d?.["@type"] === "BreadcrumbList");
  const categories = Array.isArray(breadcrumb?.itemListElement)
    ? breadcrumb.itemListElement
        .filter((c) => c?.item !== GODPRIS_BASE && typeof c?.name === "string")
        .map((c) => c.name)
    : [];
  const brand = product.brand;
  const description = cleanText($(".app-article").first().text()) || cleanText($("[data-clamped-text]").first().text());

  return {
    name: brand && !product.name.startsWith(brand) ? `${brand} ${product.name}` : product.name,
    brand: brand || null,
    category: categories.at(-1) ?? null,
    category_path: categories,
    description: description || null,
    gtin: product.gtin ? String(product.gtin) : null,
    mpn: product.mpn ? String(product.mpn) : null,
    image: Array.isArray(product.image) ? (product.image[0] ?? null) : (product.image ?? null),
    offer_count: offers.length,
    offers,
  };
}

function stockStatus(text, outOfStock) {
  if (outOfStock) return "OUT_OF_STOCK";
  if (!text) return null;
  const t = text.toLowerCase();
  if (t.startsWith("ikke på lager") || t.startsWith("utsolgt")) return "OUT_OF_STOCK";
  if (t.startsWith("på lager")) return "IN_STOCK";
  if (t.startsWith("bestillingsvare") || t.startsWith("forventet")) return "BACKORDER";
  return null;
}

function parseNok(text) {
  const digits = text.replace(/[\s ]/g, "").match(/^kr(\d+(?:,\d+)?)$/i)?.[1];
  if (!digits) return null;
  return { amount: Number(digits.replace(",", ".")), currency: "NOK" };
}

function absoluteUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value, GODPRIS_BASE);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function cleanText(text) {
  return text.replace(/\s+/g, " ").trim();
}

import { z } from "zod";
import { fetchHtml } from "../fetch.js";
import {
  GODPRIS_PAGE_SIZE,
  godprisProductUrl,
  godprisSearchUrl,
  parseGodprisProductDetail,
  parseGodprisSearchResults,
} from "../godpris-parse.js";

export function registerGodprisTools(server) {
  server.registerTool(
    "search_godpris",
    {
      description: `Search for new products on Godpris (godpris.no), a Norwegian price comparison site. Returns product names, brands and lowest prices across Norwegian retailers, ${GODPRIS_PAGE_SIZE} per page. Returns total_results, page, total_pages, and results_on_page; pagination metadata is null when unavailable.`,
      inputSchema: {
        query: z.string().describe("Search query"),
        page: z.coerce.number().int().min(1).optional().describe("Result page, starting at 1"),
      },
    },
    async (args) => {
      try {
        const page = args.page ?? 1;
        const url = godprisSearchUrl(args.query, page);
        const html = await fetchHtml(url);
        const { total_results, results } = parseGodprisSearchResults(html);

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  search_url: url,
                  total_results,
                  page,
                  total_pages: total_results == null ? null : Math.ceil(total_results / GODPRIS_PAGE_SIZE),
                  results_on_page: results.length,
                  results,
                },
                null,
                2,
              ),
            },
          ],
        };
      } catch (error) {
        return { content: [{ type: "text", text: `Error searching Godpris: ${error.message}` }], isError: true };
      }
    },
  );

  server.registerTool(
    "get_godpris_product",
    {
      description:
        "Get product details and retailer offers from a Godpris (godpris.no) product page, including price, stock status and purchase links. Offers are sorted by item price; shipping is not reported. Unknown fields are null. Prices and availability are reported by Godpris, not verified with retailers.",
      inputSchema: {
        product: z
          .string()
          .describe(
            "Godpris product URL (e.g. https://godpris.no/produkt/913897) or product ID (e.g. 913897 or si_39815519)",
          ),
      },
    },
    async (args) => {
      try {
        const url = godprisProductUrl(args.product);
        const html = await fetchHtml(url);
        const details = parseGodprisProductDetail(html);

        return {
          content: [{ type: "text", text: JSON.stringify({ url, ...details }, null, 2) }],
        };
      } catch (error) {
        return { content: [{ type: "text", text: `Error fetching Godpris product: ${error.message}` }], isError: true };
      }
    },
  );
}

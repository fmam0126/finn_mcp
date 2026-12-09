import { z } from "zod";
import { fetchHtml } from "../fetch.js";
import { parseFinnSearchPaging } from "../finn-search-data.js";
import { parseJobAdDetail, parseJobSearchResults } from "../job-parse.js";

const codes = (description) => z.array(z.string()).optional().describe(description);

// Multi-value filters map one-to-one onto FINN's query parameters.
const MULTI_FILTERS = [
  "location",
  "occupation",
  "industry",
  "education",
  "work_experience",
  "extent",
  "job_duration",
  "job_sector",
  "working_language",
  "home_office",
  "manager_role",
];

export function buildJobSearchUrl(args) {
  const params = new URLSearchParams();
  if (args.query) params.append("q", args.query);
  if (args.page && args.page > 1) params.append("page", args.page.toString());
  if (args.sort) params.append("sort", args.sort);
  for (const name of MULTI_FILTERS) {
    for (const value of args[name] ?? []) params.append(name, value);
  }
  if (args.application_deadline) params.append("applicationdeadline", args.application_deadline);
  if (args.published_today) params.append("published", "1");
  if (args.lat != null && args.lon != null) {
    params.append("lat", args.lat.toString());
    params.append("lon", args.lon.toString());
    if (args.radius) params.append("radius", args.radius.toString());
  }
  return `https://www.finn.no/job/search?${params.toString()}`;
}

export function registerJobTools(server) {
  server.registerTool(
    "search_finn_jobs",
    {
      description:
        "Search job listings (Ledige stillinger) on FINN.no Jobb. Returns title, employer, location, publish date, application deadline, salary range when given, and total_results/page/total_pages. " +
        "Filters take FINN codes; repeat a filter to match any of several codes.",
      inputSchema: {
        query: z.string().optional().describe("Free-text search (e.g. 'utvikler', 'sykepleier')"),
        page: z.coerce.number().optional().describe("Page number (50 results per page)"),
        sort: z
          .enum(["RELEVANCE", "PUBLISHED_DESC", "DEADLINE_ASC", "CLOSEST"])
          .optional()
          .describe(
            "Sort order: RELEVANCE=Mest relevant (default), PUBLISHED_DESC=Publisert (newest first), DEADLINE_ASC=Frist tidligst (earliest deadline first), CLOSEST=Nærmest (requires lat and lon)",
          ),
        location: codes(
          "Area code. Countries: 0.20001=Norge, 0.20534=Utlandet. Counties: 1.20001.22042=Agder, 1.20001.20003=Akershus, 1.20001.20007=Buskerud, 1.20001.20020=Finnmark, 1.20001.22034=Innlandet, 1.20001.20015=Møre og Romsdal, 1.20001.20018=Nordland, 1.20001.20061=Oslo, 1.20001.20012=Rogaland, 1.20001.20506=Svalbard, 1.20001.20009=Telemark, 1.20001.20019=Troms, 1.20001.20016=Trøndelag, 1.20001.20008=Vestfold, 1.20001.22046=Vestland, 1.20001.20002=Østfold",
        ),
        occupation: codes(
          "Occupation (Stilling) code, e.g. 0.23=IT utvikling, 0.22=IT drift og vedlikehold, 0.20=Ingeniør, 0.16=Helsepersonell, 0.59=Sykepleier, 0.64=Undervisning og pedagogikk, 0.77=Barnehage, 0.19=Håndverker, 0.53=Salg, 0.28=Kundeservice, 0.68=Økonomi og regnskap, 0.32=Ledelse, 0.48=Prosjektledelse, 0.26=Kontor og administrasjon, 0.31=Logistikk og lager, 0.58=Transport og sjåfør, 0.36=Mat og servering, 0.6=Butikkansatt, 0.25=Konsulent, 0.51=Rådgivning, 0.52=Saksbehandler, 0.34=Markedsfører, 0.7=Design, 0.1=Analyse, 0.24=Jurist, 0.33=Lege, 0.41=HR, personal og rekruttering, 0.46=Produksjon, 0.49=Renhold, 0.9999=Annet. Sub-occupations use 1.<parent>.<id>, e.g. 1.23.2047=Backend-utvikler, 1.23.246=AI / Maskinlæring",
        ),
        industry: codes(
          "Industry (Bransje) code, e.g. 65=IT, 8=IT - programvare, 33=IT - maskinvare, 2=Bank, finans og forsikring, 4=Bygg og anlegg, 26=Helse og omsorg, 14=Barn, skole og undervisning, 3=Butikk og varehandel, 70=Industri og produksjon, 34=Konsulent og rådgivning, 35=Kraft og energi, 69=Maritim og offshore, 46=Olje og gass, 66=Offentlig administrasjon, 59=Transport og logistikk, 53=Restaurant, mat og uteliv, 22=Forskning, utdanning og vitenskap, 58=Telekommunikasjon, 64=Økonomi og regnskap, 9999=Annet",
        ),
        education: codes(
          "Education (Utdanning): 465=Ingen utdanning, 466=Videregående (studieforberedende), 467=Videregående (yrkesfaglig), 461=Fagbrev, 462=Fagskole, 464=Høyskole/universitet lavere nivå, 463=Høyskole/universitet høyere nivå, 459=Doktorgrad",
        ),
        work_experience: codes("Experience (Arbeidserfaring): 455=Ingen erfaring, 456=Junior, 457=Erfaren, 458=Leder"),
        extent: codes("Extent (Heltid/deltid): 3947=Heltid, 3942=Deltid"),
        job_duration: codes(
          "Employment form (Ansettelsesform): 3951=Fast, 3659=Vikariat, 3952=Engasjement, 8099=Prosjekt, 1816=Sommer/Sesong, 8098=Trainee, 8900=Lærling, 8901=Bemanningsbyrå, 3954=Selvstendig næringsdrivende",
        ),
        job_sector: codes(
          "Sector (Sektor): 1813=Privat, 1812=Offentlig, 1814=Organisasjoner, 1815=Samvirke, 1816=Franchise/Selvstendig næringsdrivende",
        ),
        working_language: codes("Working language (Arbeidsspråk): 1=Norsk, 2=Engelsk"),
        home_office: codes(
          "Remote work (Hjemmekontor): 1=Delvis hjemmekontor, 2=Kun hjemmekontor, 3=Ingen hjemmekontor",
        ),
        manager_role: codes("Manager category (Lederkategori): 6702=Leder, 6719=Fagleder, 6701=Direktør"),
        application_deadline: z
          .enum(["1", "3", "7"])
          .optional()
          .describe("Application deadline (Søknadsfrist): 1=Siste frist (today), 3=Under tre døgn, 7=Under en uke"),
        published_today: z.boolean().optional().describe("If true, only show jobs published today (Nye i dag)"),
        lat: z.coerce.number().optional().describe("Latitude, for CLOSEST sort or radius search"),
        lon: z.coerce.number().optional().describe("Longitude, for CLOSEST sort or radius search"),
        radius: z.coerce.number().optional().describe("Search radius in meters around lat/lon (omit for no limit)"),
      },
    },
    async (args) => {
      try {
        if ((args.lat == null) !== (args.lon == null)) throw new Error("lat and lon must be given together");
        if (args.sort === "CLOSEST" && args.lat == null) throw new Error("sort CLOSEST requires lat and lon");
        if (args.radius && args.lat == null) throw new Error("radius requires lat and lon");
        const url = buildJobSearchUrl(args);
        const html = await fetchHtml(url);
        const results = parseJobSearchResults(html);
        const data = { search_url: url, ...parseFinnSearchPaging(html), results_on_page: results.length, results };
        return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error searching FINN jobs: ${error.message}` }], isError: true };
      }
    },
  );

  server.registerTool(
    "get_finn_job_ad",
    {
      description:
        "Get a FINN.no job ad by its FINN-kode. Returns title, employer, address, employment type, deadline, salary when given, key facts and the full description.",
      inputSchema: {
        finn_code: z.string().describe("The FINN-kode (numeric ad ID)"),
      },
    },
    async (args) => {
      try {
        const url = `https://www.finn.no/job/ad/${args.finn_code}`;
        const html = await fetchHtml(url);
        const details = parseJobAdDetail(html);
        return {
          content: [{ type: "text", text: JSON.stringify({ finn_code: args.finn_code, url, ...details }, null, 2) }],
        };
      } catch (error) {
        return { content: [{ type: "text", text: `Error fetching FINN job ad: ${error.message}` }], isError: true };
      }
    },
  );
}

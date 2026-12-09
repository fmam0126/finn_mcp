import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseJobAdDetail, parseJobSearchResults } from "../src/job-parse.js";
import { registerTools } from "../src/tools/index.js";
import { buildJobSearchUrl } from "../src/tools/job.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}.html`, import.meta.url), "utf8");
const tools = new Map();
registerTools({ registerTool: (name, _config, handler) => tools.set(name, handler) });

describe("parseJobSearchResults", () => {
  it("extracts job listings with employer, dates, salary and decoded labels", () => {
    const results = parseJobSearchResults(fixture("job-search"));
    assert.equal(results.length, 50);
    assert.deepEqual(results[0], {
      finn_code: "482184390",
      heading: "Backend-utvikler",
      job_title: "Backend-utvikler",
      company_name: "Statsbygg",
      location: "Oslo - Sentrum",
      published: "2026-12-02",
      deadline: "2027-01-06",
      positions: 3,
      salary: { min: 800000, max: 1150000, currency: "NOK" },
      url: "https://www.finn.no/job/ad/482184390",
      logo: "https://images.finncdn.no/dynamic/default/item/482184390/4d71a64a-7229-4689-85f5-af82e348ec40",
      job_type: "fulltime",
      work_experience: ["Erfaren"],
      education: ["Høyskole/universitet, lavere nivå"],
    });
    assert.equal(results[1].salary, null);
    assert.ok(results.some((r) => r.job_type === "parttime"));
  });

  it("rejects unrecognised HTML", () => {
    assert.throws(() => parseJobSearchResults("<html></html>"), /Cannot parse FINN job search/);
  });
});

describe("parseJobAdDetail", () => {
  it("extracts the JobPosting and key facts", () => {
    const detail = parseJobAdDetail(fixture("job-ad"));
    assert.equal(detail.title, "Backend-utvikler");
    assert.equal(detail.company, "Statsbygg");
    assert.equal(detail.org_number, "971278374");
    assert.deepEqual(detail.employment_type, ["FULL_TIME"]);
    assert.equal(detail.deadline, "2027-01-06");
    assert.equal(detail.address, "Biskop Gunnerus' gate 6, 0155 Oslo");
    assert.equal(detail.salary, "800 000 - 1 150 000 kr per year");
    assert.equal(detail.facts.Hjemmekontor, "Delvis hjemmekontor");
    assert.equal(detail.facts["Antall stillinger"], "3");
    assert.match(detail.description, /^Når KI tar/);
    assert.match(detail.description, /behov\?\n\nHos Statsbygg/, "paragraphs stay separated");
  });

  it("rejects pages without JobPosting data", () => {
    assert.throws(() => parseJobAdDetail("<html></html>"), /Cannot parse FINN job ad/);
  });
});

describe("search_finn_jobs", () => {
  it("maps sort and filters onto FINN query parameters", () => {
    const url = new URL(
      buildJobSearchUrl({
        query: "utvikler",
        page: 2,
        sort: "DEADLINE_ASC",
        location: ["1.20001.20061", "1.20001.20003"],
        occupation: ["0.23"],
        home_office: ["1", "2"],
        application_deadline: "7",
        published_today: true,
        lat: 59.91,
        lon: 10.75,
        radius: 5000,
      }),
    );
    assert.equal(url.origin + url.pathname, "https://www.finn.no/job/search");
    assert.equal(url.searchParams.get("q"), "utvikler");
    assert.equal(url.searchParams.get("page"), "2");
    assert.equal(url.searchParams.get("sort"), "DEADLINE_ASC");
    assert.deepEqual(url.searchParams.getAll("location"), ["1.20001.20061", "1.20001.20003"]);
    assert.deepEqual(url.searchParams.getAll("home_office"), ["1", "2"]);
    assert.equal(url.searchParams.get("applicationdeadline"), "7");
    assert.equal(url.searchParams.get("published"), "1");
    assert.equal(url.searchParams.get("radius"), "5000");
  });

  it("returns paging counts alongside results", async (t) => {
    t.mock.method(globalThis, "fetch", async () => new Response(fixture("job-search")));
    const result = await tools.get("search_finn_jobs")({ query: "utvikler" });
    assert.ok(!result.isError);
    const data = JSON.parse(result.content[0].text);
    assert.equal(data.total_results, 6795);
    assert.equal(data.total_pages, 50);
    assert.equal(data.results_on_page, 50);
  });

  it("requires coordinates for CLOSEST sort instead of letting FINN silently fall back", async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", async () => new Response(fixture("job-search")));
    const result = await tools.get("search_finn_jobs")({ sort: "CLOSEST" });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /requires lat and lon/);
    assert.equal(fetch.mock.callCount(), 0);
  });
});

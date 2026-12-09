import * as cheerio from "cheerio";
import { extractFinnSearchData } from "./finn-search-data.js";

const WORK_EXPERIENCE = { 455: "Ingen erfaring", 456: "Junior", 457: "Erfaren", 458: "Leder" };
const EDUCATION = {
  459: "Doktorgrad",
  461: "Fagbrev",
  462: "Fagskole",
  463: "Høyskole/universitet, høyere nivå",
  464: "Høyskole/universitet, lavere nivå",
  465: "Ingen utdanning",
  466: "Videregående (studieforberedende)",
  467: "Videregående (yrkesfaglig)",
};
const SEARCH_KEYS = { SEARCH_ID_JOB_FULLTIME: "fulltime", SEARCH_ID_JOB_PARTTIME: "parttime" };

// FINN timestamps are epoch milliseconds; deadlines are end-of-day in Norwegian time.
function osloDate(ms) {
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo" }).format(new Date(ms));
}

function extraLabels(doc, id, table) {
  const values = doc.extras?.find((e) => e.id === id)?.values;
  if (!Array.isArray(values) || !values.length) return undefined;
  return values.map((v) => table[v] ?? v);
}

function salary(compensation) {
  const { salary_range_min: min, salary_range_max: max } = compensation ?? {};
  if (min == null && max == null) return null;
  return { min: min ?? null, max: max ?? null, currency: "NOK" };
}

export function parseJobSearchResults(html) {
  const data = extractFinnSearchData(html);
  if (!data) throw new Error("Cannot parse FINN job search: expected search data is missing or malformed");

  return data.docs.map((doc) => {
    const id = String(doc.ad_id || doc.id);
    const result = {
      finn_code: id,
      heading: doc.heading,
      job_title: doc.job_title ?? null,
      company_name: doc.company_name ?? null,
      location: doc.location ?? null,
      published: osloDate(doc.published ?? doc.timestamp),
      deadline: osloDate(doc.deadline),
      positions: doc.no_of_positions ?? null,
      salary: salary(doc.compensation),
      url: doc.canonical_url || `https://www.finn.no/job/ad/${id}`,
      logo: doc.logo?.url || doc.image?.url || null,
    };
    const type = SEARCH_KEYS[doc.main_search_key];
    if (type) result.job_type = type;
    const experience = extraLabels(doc, "work_experience", WORK_EXPERIENCE);
    if (experience) result.work_experience = experience;
    const education = extraLabels(doc, "education", EDUCATION);
    if (education) result.education = education;
    if (doc.compensation?.additional_compensation) {
      result.additional_compensation = doc.compensation.additional_compensation;
    }
    return result;
  });
}

export function parseJobAdDetail(html) {
  const $ = cheerio.load(html);

  let posting = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      let data = JSON.parse($(el).html());
      data = data["script:ld+json"] ?? data;
      if (data["@type"] === "JobPosting") posting = data;
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  });
  if (!posting) throw new Error("Cannot parse FINN job ad: JobPosting data is missing or malformed");

  // Key facts are rendered as "Label: value" list items.
  const facts = {};
  $("li").each((_, li) => {
    if ($(li).children("li, ul, ol").length) return;
    const text = $(li).text().replace(/\s+/g, " ").trim();
    const match = text.match(/^([^:]{2,40}):\s*(.+)$/);
    if (match && !(match[1] in facts)) facts[match[1]] = match[2];
  });
  delete facts["Org.nr."];
  const orgNumber = $("li")
    .filter((_, li) => $(li).text().trim().startsWith("Org.nr.:"))
    .first()
    .text()
    .match(/\d{9}/)?.[0];

  const address = posting.jobLocation?.address;
  const salaryValue = posting.baseSalary?.value;
  return {
    title: posting.title ?? null,
    company: posting.hiringOrganization?.name ?? null,
    company_url: posting.hiringOrganization?.url ?? null,
    org_number: orgNumber ?? null,
    employment_type: posting.employmentType ?? null,
    date_posted: posting.datePosted ?? null,
    deadline: posting.validThrough ?? null,
    address: address
      ? [address.streetAddress, [address.postalCode, address.addressLocality].filter(Boolean).join(" ")]
          .filter(Boolean)
          .join(", ") || null
      : null,
    salary: salaryValue?.value
      ? `${String(salaryValue.value).replace(/\s+/g, " ")}${salaryValue.unitText ? ` per ${salaryValue.unitText.toLowerCase()}` : ""}`
      : null,
    facts,
    description: htmlToText(posting.description),
  };
}

function htmlToText(html) {
  if (!html) return null;
  const withBreaks = String(html).replace(/<br\s*\/?>|<\/(p|li|h[1-6]|div)>/gi, "\n");
  const text = cheerio
    .load(withBreaks)
    .text()
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text || null;
}

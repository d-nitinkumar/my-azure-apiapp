import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getConfiguredSchemaName, quoteSchemaIdentifier } from "./schema-config.mjs";

const sampleJobs = [
  {
    title: "Sample — Community Programs Associate",
    company: "JKCF Demo Partner",
    category: "Community Programs",
    location: "Washington, DC",
    type: "Full-time",
    workMode: "HYBRID",
    summary: "Demo listing for a role supporting student and alumni programs.",
    description:
      "This sample listing demonstrates a community-programs role for portal testing. It is fictional demonstration content, not a real vacancy.",
    responsibilities: [
      "Help coordinate virtual and in-person community programs.",
      "Support communications with students, alumni, and partner organizations.",
      "Track participation and prepare program updates.",
    ],
    requiredSkills: ["Program coordination", "Communication", "Community engagement"],
    education: "Bachelor's degree or equivalent experience",
    benefits: ["Demonstration listing only"],
    vacancies: 1,
    tags: ["Sample", "Community", "Programs"],
    logo: "JD",
    featured: true,
  },
  {
    title: "Sample — Education Data Fellow",
    company: "Sample Learning Collaborative",
    category: "Research & Data",
    location: "Remote — United States",
    type: "Fellowship",
    workMode: "REMOTE",
    summary: "Demo fellowship focused on education research and data storytelling.",
    description:
      "This sample listing demonstrates a fellowship opportunity for portal testing. It is fictional demonstration content, not a real fellowship opening.",
    responsibilities: [
      "Analyze sample education datasets and summarize key findings.",
      "Create clear charts and written briefs for varied audiences.",
      "Collaborate with a small, cross-functional research team.",
    ],
    requiredSkills: ["Data analysis", "Research", "Writing"],
    education: "Current undergraduate or graduate student",
    benefits: ["Demonstration listing only"],
    vacancies: 2,
    tags: ["Sample", "Fellowship", "Research"],
    logo: "SL",
    featured: false,
  },
  {
    title: "Sample — Youth Mentorship Internship",
    company: "Sample Youth Network",
    category: "Student Opportunities",
    location: "Chicago, IL",
    type: "Internship",
    workMode: "ON_SITE",
    summary: "Demo internship supporting youth mentorship and community events.",
    description:
      "This sample listing demonstrates an internship opportunity for portal testing. It is fictional demonstration content, not a real internship opening.",
    responsibilities: [
      "Assist with planning student workshops and community events.",
      "Prepare participant materials and follow-up communications.",
      "Help collect feedback and document program outcomes.",
    ],
    requiredSkills: ["Teamwork", "Event support", "Organization"],
    education: "Currently enrolled in an undergraduate program",
    benefits: ["Demonstration listing only"],
    vacancies: 1,
    tags: ["Sample", "Internship", "Mentorship"],
    logo: "SY",
    featured: false,
  },
];

function dateOnly(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

const schemaName = getConfiguredSchemaName();
const tableName = `${quoteSchemaIdentifier(schemaName)}.[Opportunities]`;
const connectionString = process.env.MSSQL_CONNECTION_STRING?.trim();
if (!connectionString) {
  throw new Error("MSSQL_CONNECTION_STRING is required to seed sample opportunities.");
}

const pool = await new sql.ConnectionPool(connectionString).connect();
let inserted = 0;
let skipped = 0;

try {
  const today = new Date();
  const startDate = dateOnly(today);
  const deadline = dateOnly(addDays(today, 180));

  for (const sample of sampleJobs) {
    const existing = await pool.request()
      .input("title", sql.NVarChar(240), sample.title)
      .input("company", sql.NVarChar(200), sample.company)
      .query(`SELECT TOP (1) [Id] FROM ${tableName} WHERE [Title] = @title AND [Company] = @company;`);

    if (existing.recordset.length > 0) {
      skipped += 1;
      continue;
    }

    await pool.request()
      .input("id", sql.NVarChar(64), randomUUID())
      .input("title", sql.NVarChar(240), sample.title)
      .input("company", sql.NVarChar(200), sample.company)
      .input("location", sql.NVarChar(240), sample.location)
      .input("type", sql.NVarChar(100), sample.type)
      .input("posted", sql.NVarChar(80), "Sample listing")
      .input("description", sql.NVarChar(sql.MAX), sample.description)
      .input("tags", sql.NVarChar(sql.MAX), JSON.stringify(sample.tags))
      .input("logo", sql.NVarChar(40), sample.logo)
      .input("applicationUrl", sql.NVarChar(2048), "https://example.org/")
      .input("category", sql.NVarChar(120), sample.category)
      .input("workMode", sql.NVarChar(20), sample.workMode)
      .input("summary", sql.NVarChar(1000), sample.summary)
      .input("vacancies", sql.Int, sample.vacancies)
      .input("responsibilities", sql.NVarChar(sql.MAX), JSON.stringify(sample.responsibilities))
      .input("requiredSkills", sql.NVarChar(sql.MAX), JSON.stringify(sample.requiredSkills))
      .input("education", sql.NVarChar(500), sample.education)
      .input("benefits", sql.NVarChar(sql.MAX), JSON.stringify(sample.benefits))
      .input("startDate", sql.Date, startDate)
      .input("deadline", sql.Date, deadline)
      .input("applicationInstructions", sql.NVarChar(2000), "Demo data only. This sample is not accepting real applications.")
      .input("featured", sql.Bit, sample.featured)
      .query(`INSERT INTO ${tableName} (
        [Id], [Title], [Company], [Location], [Type], [Posted], [Description], [TagsJson], [Logo],
        [ApplicationUrl], [Status], [Category], [WorkMode], [Summary], [Vacancies],
        [ResponsibilitiesJson], [RequiredSkillsJson], [Education], [BenefitsJson],
        [ApplicationStartDate], [ApplicationDeadline], [ApplicationInstructions], [Featured], [PublishedAt]
      ) VALUES (
        @id, @title, @company, @location, @type, @posted, @description, @tags, @logo,
        @applicationUrl, N'PUBLISHED', @category, @workMode, @summary, @vacancies,
        @responsibilities, @requiredSkills, @education, @benefits,
        @startDate, @deadline, @applicationInstructions, @featured, SYSUTCDATETIME()
      );`);

    inserted += 1;
  }
} finally {
  await pool.close();
}

process.stdout.write(
  `Sample opportunities seeded in schema ${schemaName}: ${inserted} added, ${skipped} already existed.\n`,
);

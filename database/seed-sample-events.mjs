import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getConfiguredSchemaName, quoteSchemaIdentifier } from "./schema-config.mjs";

const sampleEvents = [
  {
    title: "Sample — Scholar Welcome Meetup",
    type: "Networking",
    time: "5:30 PM–7:00 PM ET",
    location: "Washington, DC",
    isVirtual: false,
    description: "SAMPLE EVENT for portal demonstration. Meet fellow Scholars, exchange introductions, and learn how to get involved in the JKCF community. This is fictional demo content, not a scheduled real event.",
    accent: "blue",
  },
  {
    title: "Sample — Career Stories: Alumni Panel",
    type: "Career & Networking",
    time: "6:00 PM–7:15 PM ET",
    location: "Online",
    isVirtual: true,
    description: "SAMPLE EVENT for portal demonstration. Alumni share career lessons, transitions, and practical advice, followed by audience questions. This is fictional demo content, not a scheduled real event.",
    accent: "gold",
  },
  {
    title: "Sample — Building a Strong Graduate Application",
    type: "Workshop",
    time: "4:00 PM–5:30 PM ET",
    location: "Online",
    isVirtual: true,
    description: "SAMPLE EVENT for portal demonstration. A guided workshop on planning graduate applications, organizing materials, and telling a clear academic story. This is fictional demo content, not a scheduled real event.",
    accent: "green",
  },
  {
    title: "Sample — Mentorship Match Coffee",
    type: "Mentorship",
    time: "10:00 AM–11:30 AM CT",
    location: "Chicago, IL",
    isVirtual: false,
    description: "SAMPLE EVENT for portal demonstration. Connect with volunteer mentors for a relaxed conversation about goals, choices, and making the most of a mentoring relationship. This is fictional demo content, not a scheduled real event.",
    accent: "coral",
  },
  {
    title: "Sample — Community Service Planning Lab",
    type: "Community",
    time: "1:00 PM–2:30 PM ET",
    location: "Online",
    isVirtual: true,
    description: "SAMPLE EVENT for portal demonstration. Share ideas and design a small community service project with other members. This is fictional demo content, not a scheduled real event.",
    accent: "violet",
  },
  {
    title: "Sample — Alumni Connections: Boston",
    type: "Alumni Meetup",
    time: "6:30 PM–8:00 PM ET",
    location: "Boston, MA",
    isVirtual: false,
    description: "SAMPLE EVENT for portal demonstration. An informal regional meetup for Scholars and Alumni to reconnect and welcome new members. This is fictional demo content, not a scheduled real event.",
    accent: "blue",
  },
  {
    title: "Sample — Finding Your First Research Opportunity",
    type: "Webinar",
    time: "3:00 PM–4:00 PM ET",
    location: "Online",
    isVirtual: true,
    description: "SAMPLE EVENT for portal demonstration. Explore ways to find research experiences, approach faculty, and prepare for an introductory research role. This is fictional demo content, not a scheduled real event.",
    accent: "gold",
  },
  {
    title: "Sample — Student Wellbeing Check-In",
    type: "Wellness",
    time: "12:00 PM–1:00 PM ET",
    location: "Online",
    isVirtual: true,
    description: "SAMPLE EVENT for portal demonstration. A peer conversation about balancing commitments, finding support, and building healthy routines. This is fictional demo content, not a scheduled real event.",
    accent: "green",
  },
  {
    title: "Sample — Public Service and Policy Careers",
    type: "Career Panel",
    time: "5:00 PM–6:30 PM ET",
    location: "New York, NY",
    isVirtual: false,
    description: "SAMPLE EVENT for portal demonstration. Hear from professionals about pathways into public service, policy, and nonprofit leadership. This is fictional demo content, not a scheduled real event.",
    accent: "coral",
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
const tableName = `${quoteSchemaIdentifier(schemaName)}.[Events]`;
const connectionString = process.env.MSSQL_CONNECTION_STRING?.trim();
if (!connectionString) {
  throw new Error("MSSQL_CONNECTION_STRING is required to seed sample events.");
}

const pool = await new sql.ConnectionPool(connectionString).connect();
let inserted = 0;
let skipped = 0;

try {
  const today = new Date();

  for (const [index, event] of sampleEvents.entries()) {
    const existing = await pool.request()
      .input("title", sql.NVarChar(240), event.title)
      .query(`SELECT TOP (1) [Id] FROM ${tableName} WHERE [Title] = @title;`);

    if (existing.recordset.length > 0) {
      skipped += 1;
      continue;
    }

    const eventDate = addDays(today, 14 + index * 21);
    await pool.request()
      .input("id", sql.NVarChar(64), randomUUID())
      .input("title", sql.NVarChar(240), event.title)
      .input("type", sql.NVarChar(100), event.type)
      .input("eventDate", sql.Date, dateOnly(eventDate))
      .input("eventTime", sql.NVarChar(120), event.time)
      .input("location", sql.NVarChar(240), event.location)
      .input("isVirtual", sql.Bit, event.isVirtual)
      .input("description", sql.NVarChar(sql.MAX), event.description)
      .input("registrationEnabled", sql.Bit, true)
      .input("accent", sql.NVarChar(40), event.accent)
      .query(`INSERT INTO ${tableName} (
        [Id], [Title], [Type], [EventDate], [EventTime], [Location],
        [IsVirtual], [Description], [RegistrationEnabled], [Accent]
      ) VALUES (
        @id, @title, @type, @eventDate, @eventTime, @location,
        @isVirtual, @description, @registrationEnabled, @accent
      );`);

    inserted += 1;
  }
} finally {
  await pool.close();
}

process.stdout.write(
  `Sample events seeded in schema ${schemaName}: ${inserted} added, ${skipped} already existed.\n`,
);

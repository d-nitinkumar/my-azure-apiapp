import assert from "node:assert/strict";
import sql from "mssql";
import { test } from "node:test";
import type { ProfileRecord } from "../../../src/features/profile/dao/profile.dao";
import { SqlServerProfileDao } from "../../../src/features/profile/dao/sql-server-profile.dao";

function rowFrom(profile: ProfileRecord) {
  return {
    ClerkUserId: profile.id,
    Name: profile.name,
    Role: profile.role,
    Location: profile.location,
    Bio: profile.bio,
    InterestsJson: JSON.stringify(profile.interests),
    GraduationYear: profile.graduationYear,
    AvatarUrl: profile.avatarUrl,
    Completion: profile.completion,
    Context: profile.context,
  };
}

function createDao(resultRow: ReturnType<typeof rowFrom>) {
  const calls: Array<{ text: string; inputs: Map<string, unknown> }> = [];
  const inputs = new Map<string, unknown>();
  const request = {
    input(name: string, _type: unknown, value: unknown) {
      inputs.set(name, value);
      return request;
    },
    async query<T>(text: string) {
      calls.push({ text, inputs: new Map(inputs) });
      return { recordset: [resultRow as T] };
    },
  };
  const pool = { request: () => request } as unknown as sql.ConnectionPool;
  const dao = new SqlServerProfileDao(
    () => ({ connectionString: "Server=example.invalid", schema: "b2c" }),
    async () => pool,
  );
  return { dao, calls };
}

const profile: ProfileRecord = {
  id: "user-123",
  name: "Alex Member",
  role: "Scholar",
  location: "Boston, MA",
  bio: "Community volunteer.",
  interests: ["Mentorship", "Education"],
  graduationYear: null,
  avatarUrl: null,
  completion: 83,
  context: "JKCF community member",
};

test("profile DAO reads saved profile records from the configured SQL schema", async () => {
  const { dao, calls } = createDao(rowFrom(profile));
  const result = await dao.getByUserId(profile.id);

  assert.deepEqual(result, profile);
  assert.match(calls[0]?.text ?? "", /FROM \[b2c\]\.\[MemberProfiles\]/);
  assert.equal(calls[0]?.inputs.get("UserId"), profile.id);
});

test("profile DAO creates a missing profile row in SQL and returns persisted values", async () => {
  const { dao, calls } = createDao(rowFrom(profile));
  const result = await dao.createIfMissing(profile);

  assert.deepEqual(result, profile);
  assert.match(calls[0]?.text ?? "", /WITH \(UPDLOCK, HOLDLOCK\)/);
  assert.match(calls[0]?.text ?? "", /INSERT INTO \[b2c\]\.\[MemberProfiles\]/);
  assert.equal(calls[0]?.inputs.get("InterestsJson"), JSON.stringify(profile.interests));
  assert.equal(calls[0]?.inputs.get("GraduationYear"), null);
});

test("profile DAO updates the database row rather than storing profile state in process memory", async () => {
  const updatedProfile = { ...profile, location: "Oakland, CA" };
  const { dao, calls } = createDao(rowFrom(updatedProfile));
  const result = await dao.update(updatedProfile);

  assert.equal(result.location, "Oakland, CA");
  assert.match(calls[0]?.text ?? "", /UPDATE \[b2c\]\.\[MemberProfiles\]/);
  assert.match(calls[0]?.text ?? "", /OUTPUT\s+INSERTED\.\[ClerkUserId\]/);
  assert.equal(calls[0]?.inputs.get("Location"), "Oakland, CA");
});

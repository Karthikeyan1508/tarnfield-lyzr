import test from "node:test"
import assert from "node:assert/strict"
import { PGlite } from "@electric-sql/pglite"
import { readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { guide, evaluate, easternDay } from "../reference/appetite.ts"

test("Database enforces authority, message approval and immutable records", async () => {
  const db = new PGlite()
  try {
    await db.exec(
      await readFile(new URL("../db/001_intake.sql", import.meta.url), "utf8")
    )
    const staff = {}
    for (const [i, role] of [
      "assistant",
      "underwriter",
      "senior",
      "cuo",
      "compliance",
    ].entries()) {
      staff[role] = randomUUID()
      await db.query(
        "insert into tarnfield.staff(id,name,role,access_hash) values($1,$2,$2,$3)",
        [staff[role], role, String(i).repeat(64)]
      )
    }
    await db.query(
      "insert into tarnfield.guide_versions values ($1,$2,now())",
      [guide.version, guide]
    )
    const today = easternDay()
    async function make(tiv, patch = {}, sid = randomUUID(), revision = 1) {
      const facts = {
        operation: "Book distribution",
        claimCount: 0,
        lossPeriod: {
          from: "2019-01-01",
          through: "2023-12-31",
          issued: today,
        },
        reviewDate: today,
        states: ["TX"],
        construction: "Masonry",
        coverage: "both",
        glUSD: 1000000,
        applicationUSD: tiv,
        scheduleUSD: tiv,
        openIssues: [],
        ...patch,
      }
      const id = randomUUID()
      if (revision === 1)
        await db.query(
          "insert into tarnfield.submissions(id,applicant,created_by,fingerprint) values($1,'Test',$2,$3)",
          [sid, staff.assistant, sid]
        )
      await db.query(
        "insert into tarnfield.reviews(id,submission_id,revision,guide_version,reviewed_on,packet,result) values($1,$2,$3,$4,$5,$6,$7)",
        [id, sid, revision, guide.version, today, facts, evaluate(facts)]
      )
      return id
    }
    const decide = (
      id,
      role,
      action = "quote",
      reason = "Reviewed schedule and application"
    ) =>
      db.query(
        "insert into tarnfield.decisions(review_id,actor_id,actor_role,action,reason) values ($1,$2,'cuo',$3,$4)",
        [id, staff[role], action, reason]
      )
    const small = await make(10000000)
    await assert.rejects(decide(small, "assistant"), /Underwriter required/)
    await assert.rejects(decide(small, "compliance"), /Underwriter required/)
    await assert.rejects(
      decide(small, "underwriter", "decline", " \t"),
      /check constraint/
    )
    await decide(small, "underwriter")
    await assert.rejects(decide(small, "underwriter"), /unique constraint/)
    assert.equal(
      (await db.query("select actor_role from tarnfield.decisions")).rows[0]
        .actor_role,
      "underwriter"
    )
    for (const tiv of [10000001, 50000000]) {
      const id = await make(tiv)
      await assert.rejects(decide(id, "underwriter"), /Insufficient/)
      await decide(id, "senior")
    }
    const big = await make(50000001)
    await assert.rejects(decide(big, "senior"), /Insufficient/)
    await decide(big, "cuo")
    const exception = await make(7600000, { glUSD: 2000001 })
    await assert.rejects(decide(exception, "cuo"), /requires referral/)
    await assert.rejects(
      decide(exception, "underwriter", "decline"),
      /requires referral/
    )
    await decide(exception, "underwriter", "refer")
    const held = await make(9800000, { scheduleUSD: 12000000 })
    await assert.rejects(decide(held, "cuo", "refer"), /incomplete/)
    const stale = await make(1000, {
      reviewDate: "2024-02-01",
      lossPeriod: {
        from: "2019-01-01",
        through: "2023-12-31",
        issued: "2024-01-15",
      },
    })
    await assert.rejects(decide(stale, "cuo"), /expired/)
    const sid = randomUUID(),
      old = await make(5000, {}, sid)
    await make(5500, {}, sid, 2)
    await assert.rejects(decide(old, "cuo"), /superseded/)
    const approve = (role) =>
      db.query(
        "insert into tarnfield.broker_messages(review_id,approved_by,body) values ($1,$2,'Please confirm the total.')",
        [held, staff[role]]
      )
    await assert.rejects(approve("compliance"), /Approver required/)
    await approve("assistant")
    assert.equal(
      (await db.query("select * from tarnfield.audit_events")).rows.length,
      6
    )
    await assert.rejects(
      db.exec("delete from tarnfield.audit_events"),
      /Append/
    )
    await assert.rejects(
      db.exec("update tarnfield.reviews set revision=99"),
      /Append/
    )
  } finally {
    await db.close()
  }
})

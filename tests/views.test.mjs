import { test } from "node:test"
import assert from "node:assert/strict"
import { homeView, viewStaff, views } from "../lib/workspace-views.ts"
import { outcome, reviewerName } from "../lib/decisions.ts"

test("shared view changes never grant an account extra authority", () => {
  for (const role of [
    "assistant",
    "underwriter",
    "senior",
    "cuo",
    "compliance",
  ]) {
    const staff = { id: "actual", name: "Real user", role, reviewers: [] }
    for (const view of Object.keys(views)) {
      const operator = viewStaff(view, staff)
      assert.equal(operator.id, staff.id)
      assert.equal(operator.role, homeView(role) === view ? role : "compliance")
    }
  }
})
test("practice personas can hand off and display a final outcome without using staff accounts", () => {
  const standard = viewStaff("underwriter"),
    senior = viewStaff("senior")
  assert.notEqual(standard.id, senior.id)
  assert.equal(standard.reviewers[0].id, senior.id)
  const original = { action: "refer", actor: standard.name, events: [] }
  assert.equal(reviewerName(original), "Unassigned")
  const assigned = {
    ...original,
    events: [{ event: "referral_assigned", assignee: senior.name }],
  }
  assert.equal(reviewerName(assigned), senior.name)
  assert.equal(outcome(assigned).action, "refer")
  const resolved = {
    ...assigned,
    events: [
      ...assigned.events,
      { event: "referral_resolved", action: "quote", actor: senior.name },
    ],
  }
  assert.equal(outcome(resolved).action, "quote")
  assert.equal(reviewerName(resolved), senior.name)
  assert.equal(original.action, "refer")
})
